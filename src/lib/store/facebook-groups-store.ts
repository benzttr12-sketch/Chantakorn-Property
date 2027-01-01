'use client';

import { doc, getDocFromServer, runTransaction, setDoc } from 'firebase/firestore';
import { dataBackend } from '@/lib/backend';
import { auth, db } from '@/lib/firebase/client';
import {
  appendPostLog,
  type TeamFacebookGroup,
  type FacebookGroupPostEntry,
  validateFacebookGroups,
  validatePostLog,
} from '@/lib/facebook-groups';
import {
  type FacebookQueueSettings,
  validateQueueSettings,
} from '@/lib/facebook-queue';

const GROUPS_DOC_ID = 'facebook_groups';
const POSTS_DOC_ID = 'facebook_group_posts';
const QUEUE_CONFIG_DOC_ID = 'facebook_queue';

// Local/demo mode keeps group data private to this loaded module.
const localSettings = new Map<string, { groups?: TeamFacebookGroup[]; entries?: FacebookGroupPostEntry[]; dailyLimit?: number }>();

async function requireFirebaseSession() {
  if (!db) throw new Error('ระบบฐานข้อมูล Firebase ยังไม่ได้ตั้งค่า');
  if (!auth) {
    throw new Error('กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนจัดการกลุ่ม Facebook');
  }
  await auth.authStateReady();
  if (!auth.currentUser) {
    throw new Error('กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนจัดการกลุ่ม Facebook');
  }
  return { database: db, userId: auth.currentUser.uid };
}

export async function loadFacebookGroups(): Promise<TeamFacebookGroup[]> {
  if (dataBackend === 'firebase') {
    const { database } = await requireFirebaseSession();
    const snapshot = await getDocFromServer(doc(database, 'settings', GROUPS_DOC_ID));
    return snapshot.exists() ? validateFacebookGroups(snapshot.data().groups) : [];
  }
  return validateFacebookGroups(localSettings.get(GROUPS_DOC_ID)?.groups);
}

export async function saveFacebookGroups(groups: TeamFacebookGroup[]): Promise<TeamFacebookGroup[]> {
  const validated = validateFacebookGroups(groups);
  if (dataBackend === 'firebase') {
    const { database, userId } = await requireFirebaseSession();
    await setDoc(doc(database, 'settings', GROUPS_DOC_ID), {
      groups: validated,
      updated_at: new Date().toISOString(),
      updated_by: userId,
    });
    return validated;
  }
  localSettings.set(GROUPS_DOC_ID, { groups: validated });
  return validated;
}

export async function loadFacebookGroupPosts(): Promise<FacebookGroupPostEntry[]> {
  if (dataBackend === 'firebase') {
    const { database } = await requireFirebaseSession();
    const snapshot = await getDocFromServer(doc(database, 'settings', POSTS_DOC_ID));
    return snapshot.exists() ? validatePostLog(snapshot.data().entries) : [];
  }
  return validatePostLog(localSettings.get(POSTS_DOC_ID)?.entries);
}

export async function recordFacebookGroupPost(
  groupId: string,
  propertyId: string,
): Promise<FacebookGroupPostEntry[]> {
  if (dataBackend === 'firebase') {
    const { database, userId } = await requireFirebaseSession();
    const ref = doc(database, 'settings', POSTS_DOC_ID);
    return runTransaction(database, async transaction => {
      const snapshot = await transaction.get(ref);
      const current = snapshot.exists() ? validatePostLog(snapshot.data().entries) : [];
      const next = appendPostLog(current, {
        groupId,
        propertyId,
        postedAt: new Date().toISOString(),
        postedBy: userId,
      });
      transaction.set(ref, {
        entries: next,
        updated_at: new Date().toISOString(),
      });
      return next;
    });
  }
  const current = validatePostLog(localSettings.get(POSTS_DOC_ID)?.entries);
  const next = appendPostLog(current, {
    groupId,
    propertyId,
    postedAt: new Date().toISOString(),
    postedBy: 'local',
  });
  localSettings.set(POSTS_DOC_ID, { entries: next });
  return next;
}

export async function loadFacebookQueueSettings(): Promise<FacebookQueueSettings> {
  if (dataBackend === 'firebase') {
    const { database } = await requireFirebaseSession();
    const snapshot = await getDocFromServer(doc(database, 'settings', QUEUE_CONFIG_DOC_ID));
    return snapshot.exists() ? validateQueueSettings(snapshot.data()) : validateQueueSettings(null);
  }
  return validateQueueSettings(localSettings.get(QUEUE_CONFIG_DOC_ID));
}

export async function saveFacebookQueueSettings(
  settings: FacebookQueueSettings,
): Promise<FacebookQueueSettings> {
  const validated = validateQueueSettings(settings);
  if (dataBackend === 'firebase') {
    const { database, userId } = await requireFirebaseSession();
    await setDoc(doc(database, 'settings', QUEUE_CONFIG_DOC_ID), {
      dailyLimit: validated.dailyLimit,
      updated_at: new Date().toISOString(),
      updated_by: userId,
    });
    return validated;
  }
  localSettings.set(QUEUE_CONFIG_DOC_ID, { dailyLimit: validated.dailyLimit });
  return validated;
}
