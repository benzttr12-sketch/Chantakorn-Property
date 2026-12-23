'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { 
  Building2, 
  Lock, 
  Mail, 
  ArrowRight, 
  AlertCircle,
  ShieldAlert,
  Copy,
  Check,
  ExternalLink,
  Sparkles,
  Info
} from 'lucide-react';
import { dataBackend } from '@/lib/backend';
import { signInWithGoogle, loginWithEmail, getCurrentUserProfile } from '@/lib/auth-helpers';

/** Map raw Firebase error codes to Thai messages staff can act on. */
function friendlyAuthError(err: any): string {
  const code = err?.code || '';
  const map: Record<string, string> = {
    'auth/invalid-credential': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาลองอีกครั้ง',
    'auth/wrong-password': 'รหัสผ่านไม่ถูกต้อง กรุณาลองอีกครั้ง',
    'auth/user-not-found': 'ไม่พบบัญชีผู้ใช้งานนี้ในระบบ',
    'auth/too-many-requests': 'พยายามหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่',
    'auth/network-request-failed': 'เครือข่ายขัดข้อง กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่',
    'auth/invalid-email': 'รูปแบบอีเมลไม่ถูกต้อง',
    'auth/popup-closed-by-user': 'คุณปิดหน้าต่าง Google ก่อนเข้าสู่ระบบสำเร็จ กรุณาลองอีกครั้ง',
    'auth/cancelled-popup-request': 'มีหน้าต่างเข้าสู่ระบบเปิดอยู่แล้ว กรุณาดำเนินการในหน้าต่างนั้น',
    'auth/web-storage-unsupported': 'เบราว์เซอร์นี้ไม่รองรับการเก็บสถานะเข้าสู่ระบบ กรุณาเปิดเว็บใน Chrome, Edge หรือ Safari โดยตรง',
    'auth/internal-error': 'รับผลเข้าสู่ระบบจาก Google ไม่สำเร็จ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง',
    'auth/session-changed': 'บัญชีเข้าสู่ระบบเปลี่ยนไป กรุณาเลือกบัญชีแล้วลองอีกครั้ง',
  };
  if (map[code]) return map[code];
  if (err?.message?.includes('invalid-credential') || err?.message?.includes('wrong-password')) return map['auth/invalid-credential'];
  return err?.message || 'ไม่สามารถเข้าสู่ระบบได้ กรุณาลองใหม่อีกครั้ง';
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = searchParams?.get('redirect');
  const reason = searchParams?.get('reason');
  const needsStaff = reason === 'admin_required' || /^\/admin(?:\/|[?#]|$)/.test(redirectTarget || '');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isUnauthorizedDomain, setIsUnauthorizedDomain] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const activeRef = React.useRef(true);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [restoreFailed, setRestoreFailed] = useState(false);

  const handleSuccessfulAuth = (role: string) => {
    const isStaff = role === 'ADMIN' || role === 'AGENT';
    if (needsStaff && !isStaff) {
      setCheckingSession(false);
      setLoading(false);
      setError('บัญชีนี้ยังไม่มีสิทธิ์เข้าหลังบ้าน กรุณากดเข้าสู่ระบบด้วย Google แล้วเลือกบัญชีเจ้าหน้าที่ หรือติดต่อผู้ดูแลระบบ');
      return;
    }
    // URL parsing strips tabs/newlines before resolving a destination, so a
    // value such as /<newline>/host must not become an external redirect.
    if (redirectTarget?.startsWith('/') && !redirectTarget.startsWith('//') && !/[\\\u0000-\u001f\u007f]/.test(redirectTarget)) {
      router.replace(redirectTarget);
      return;
    }
    if (isStaff) {
      router.replace('/admin');
    } else {
      router.replace('/profile');
    }
  };

  // The Google redirect flow lands back on this page after sign-in. Consume
  // the pending redirect result / existing session on mount and continue to
  // the right destination; without this the page would sit on the form even
  // though sign-in already succeeded. A failed redirect (blocked provider,
  // domain mismatch, storage) is surfaced instead of swallowed.
  React.useEffect(() => {
    let active = true;
    activeRef.current = true;
    setCheckingSession(true);
    setRestoreFailed(false);
    let waiting = true;
    const timer = window.setTimeout(() => {
      if (!active || !waiting) return;
      waiting = false;
      setCheckingSession(false);
      setRestoreFailed(true);
      setError('การตรวจสอบบัญชีใช้เวลานาน กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง');
    }, 20000);
    getCurrentUserProfile({ surfaceRedirectError: true })
      .then(profile => {
        if (!active || !waiting) return;
        waiting = false;
        window.clearTimeout(timer);
        if (profile) handleSuccessfulAuth(profile.role);
        else setCheckingSession(false);
      })
      .catch(err => {
        if (!active || !waiting) return;
        waiting = false;
        window.clearTimeout(timer);
        setRestoreFailed(true);
        setCheckingSession(false);
        setError('ตรวจสอบสถานะเข้าสู่ระบบไม่สำเร็จ: ' + friendlyAuthError(err));
      });
    return () => { active = false; activeRef.current = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionAttempt]);

  const handleGoogleLogin = async () => {
    if (checkingSession || loading) return;
    setRestoreFailed(false);
    setError('');
    setIsUnauthorizedDomain(false);
    setLoading(true);
    try {
      const profile = await signInWithGoogle();
      if (activeRef.current) handleSuccessfulAuth(profile.role);
    } catch (err: any) {
      if (!activeRef.current) return;
      console.error('Google sign-in error:', err);
      if (err?.code === 'auth/unauthorized-domain' || err?.message?.includes('unauthorized-domain')) {
        setIsUnauthorizedDomain(true);
      }
      setError(friendlyAuthError(err));
      setLoading(false);
    }
  };

  const handleCopyCurrentDomain = () => {
    if (typeof window !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(window.location.hostname).then(() => {
        setCopiedDomain(true);
        setTimeout(() => setCopiedDomain(false), 2500);
      }).catch(() => setCopiedDomain(false));
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checkingSession || loading) return;
    setIsUnauthorizedDomain(false);
    setRestoreFailed(false);
    setError('');
    setLoading(true);



    if (dataBackend === 'firebase') {
      try {
        const profile = await loginWithEmail(email.trim(), password);
        if (!activeRef.current) return;
        handleSuccessfulAuth(profile.role);
        return;
      } catch (err: any) {
        if (!activeRef.current) return;
        setError(friendlyAuthError(err));
        setLoading(false);
        return;
      }
    }

    setError('กรุณาตั้งค่า Firebase เพื่อเข้าสู่ระบบสมาชิก');
    setLoading(false);
  };

  return (
    <div>
      <div className="text-center mb-6">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-950">
          {needsStaff ? 'เข้าสู่ระบบหลังบ้าน' : 'เข้าสู่ระบบสมาชิก'}
        </h1>
        <p className="mt-2 text-sm text-brand-muted">
          {needsStaff ? 'ใช้บัญชีผู้ดูแลระบบหรือนายหน้าที่ได้รับสิทธิ์' : 'ดูทรัพย์ที่บันทึกไว้และจัดการโปรไฟล์ส่วนตัว'}
        </p>
      </div>
    <div className="bg-white py-8 px-6 sm:px-10 rounded-3xl border border-surface-border shadow-xl">
      {/* Reason notice if redirected from admin or protected route */}
      {reason === 'auth_required' && !needsStaff && (
        <div className="mb-5 p-3.5 bg-amber-50/80 border border-amber-200/80 rounded-2xl flex items-center space-x-3 text-xs text-amber-900 shadow-xs">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
          <span>
            <strong>ต้องเข้าสู่ระบบก่อน:</strong> กรุณาเข้าสู่ระบบด้วยบัญชีของคุณเพื่อเข้าถึงหน้านี้
          </span>
        </div>
      )}

      {reason === 'admin_required' && (
        <div className="mb-5 p-3.5 bg-amber-50/80 border border-amber-200/80 rounded-2xl flex items-center space-x-3 text-xs text-amber-900 shadow-xs">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
          <span>
            บัญชีนี้ยังไม่มีสิทธิ์เข้าถึงระบบหลังบ้าน กรุณาเลือกบัญชีเจ้าหน้าที่ที่ได้รับสิทธิ์
          </span>
        </div>
      )}

      {error && !isUnauthorizedDomain && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-600 flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
          {restoreFailed && (
            <button type="button" disabled={loading || checkingSession} className="shrink-0 underline font-semibold"
              onClick={() => { setError(''); setCheckingSession(true); setSessionAttempt(attempt => attempt + 1); }}>ตรวจสอบอีกครั้ง</button>
          )}
        </div>
      )}

      {isUnauthorizedDomain && (
        <div className="mb-5 p-4 bg-amber-50/90 border border-amber-300 rounded-2xl text-xs text-amber-950 space-y-3 shadow-xs animate-in fade-in">
          <div className="flex items-start space-x-2.5">
            <Info className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1 flex-1">
              <h4 className="font-extrabold text-amber-900 text-xs">
                โดเมนนี้ยังไม่ได้รับอนุญาตสำหรับ Google Sign-In ใน Firebase Console
              </h4>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                กรุณาให้ผู้ดูแลเพิ่มโดเมนที่แสดงด้านล่างใน <strong>Firebase Console &gt; Authentication &gt; Settings &gt; Authorized domains</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between bg-white p-2.5 rounded-xl border border-amber-200 text-xs font-mono">
            <span className="truncate text-navy-950 font-bold">
              {typeof window !== 'undefined' ? window.location.hostname : 'run.app'}
            </span>
            <button
              type="button"
              onClick={handleCopyCurrentDomain}
              className="ml-2 px-3 py-1 bg-amber-500 hover:bg-amber-600 text-navy-950 rounded-lg text-[11px] font-bold flex items-center space-x-1 shrink-0 transition-colors cursor-pointer"
            >
              {copiedDomain ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>คัดลอกแล้ว!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>คัดลอกโดเมน</span>
                </>
              )}
            </button>
          </div>

          <div className="pt-2 border-t border-amber-200/80 space-y-1.5">
            <span className="font-bold text-[11px] text-amber-900 block">
              กรุณาเข้าสู่ระบบด้วยอีเมลและรหัสผ่านของเจ้าหน้าที่ด้านล่าง หรือติดต่อผู้ดูแลระบบหากยังไม่มีสิทธิ์
            </span>
          </div>
        </div>
      )}

      {/* Google Sign-in Button */}
      {dataBackend === 'firebase' && <>
        <button
          id="google-signin-btn"
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading || checkingSession}
          className="w-full flex items-center justify-center space-x-3 py-3 px-4 border border-gray-300 rounded-xl shadow-xs bg-white hover:bg-gray-50 text-xs sm:text-sm font-bold text-gray-700 transition-all cursor-pointer disabled:opacity-50"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
          <span>{loading ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบด้วย Google'}</span>
        </button>
      </>}

      <div className="relative my-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-gray-200" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="px-3 bg-white text-gray-500 font-medium">หรือเข้าสู่ระบบด้วยอีเมล</span>
        </div>
      </div>

      <form onSubmit={handleLogin} className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-navy-950 mb-1.5">
            อีเมล (Email)
          </label>
          <div className="relative">
            <input
              id="login-email-input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-10 pr-4 py-2.5 text-xs sm:text-sm text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden transition-all"
              placeholder="admin@chantakornproperty.com"
            />
            <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-navy-950">
              รหัสผ่าน (Password)
            </label>
            <Link
              href="/forgot-password"
              className="text-[11px] text-gold-600 hover:text-gold-700 font-medium"
            >
              ลืมรหัสผ่าน?
            </Link>
          </div>
          <div className="relative">
            <input
              id="login-password-input"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-10 pr-4 py-2.5 text-xs sm:text-sm text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden transition-all"
              placeholder="••••••••"
            />
            <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          </div>
        </div>

        <button
          id="login-submit-btn"
          type="submit"
          disabled={loading || checkingSession}
          className="w-full py-3 px-4 bg-navy-950 hover:bg-navy-900 text-gold-400 font-bold text-xs sm:text-sm rounded-xl shadow-md transition-all flex items-center justify-center space-x-2 disabled:opacity-50 mt-2 cursor-pointer"
        >
          <span>{checkingSession ? 'กำลังตรวจสอบสถานะเข้าสู่ระบบ...' : loading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>

      <div className="mt-6 pt-4 border-t border-gray-100 text-center">
        {needsStaff ? (
          <Link href="/" className="text-sm font-semibold text-navy-900 underline">กลับหน้าเว็บไซต์</Link>
        ) : <p className="text-xs text-brand-muted">
          ยังไม่มีบัญชีผู้ใช้งาน?{' '}
          <Link href="/register" className="text-gold-600 font-bold hover:underline">
            สมัครสมาชิกใหม่
          </Link>
        </p>}
      </div>
    </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-[60vh] bg-surface-bg flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link href="/" className="inline-flex items-center space-x-3 group">
          <div className="w-11 h-11 rounded-xl bg-linear-to-br/srgb from-gold-400 to-gold-600 flex items-center justify-center text-navy-950 font-bold shadow-md">
            <Building2 className="w-7 h-7 text-navy-950" />
          </div>
          <div className="text-left">
            <span className="text-navy-950 font-extrabold text-xl tracking-wider block leading-none">
              CHANTAKORN
            </span>
            <span className="text-gold-600 text-xs font-bold tracking-widest leading-tight block">
              PROPERTY
            </span>
          </div>
        </Link>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <Suspense fallback={<div className="bg-white p-8 rounded-3xl text-center text-xs">กำลังโหลด...</div>}>
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
