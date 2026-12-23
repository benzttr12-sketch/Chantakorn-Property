import { Hono, type Context } from 'hono';
import { asc, eq, gt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { agents, profiles } from './db/schema.ts';
import { authorizePropertyStaff, canWriteProperties, type PropertyAuthEnv } from './property-auth.ts';
import { matchAllowedOrigin } from './media-validation.ts';
import { readBoundedJson } from './property-input.ts';
import { auditedMutation } from './audited-mutation.ts';
import { parseAgentInput, parseAgentListQuery, serializeAgent, validAgentId } from './agent-input.ts';

const MAX_AGENT_BODY_BYTES = 768 * 1024;
const agentAdmin = new Hono<{ Bindings: PropertyAuthEnv }>();
type Ctx = Context<{ Bindings: PropertyAuthEnv }>;

async function authorizeAgentWrite(c: Ctx) {
  c.header('Cache-Control', 'private, no-store');
  if (!canWriteProperties(c.env, c.req.header('Origin'))) {
    return { ok: false as const, status: 503 as const, error: 'Agent mutations are disabled' };
  }
  const staff = await authorizePropertyStaff(c.env, c.req.header('Authorization'), true);
  if (!staff.ok) return staff;
  if (staff.role !== 'ADMIN') {
    return { ok: false as const, status: 403 as const, error: 'Only approved administrators may change agents' };
  }
  return staff;
}

agentAdmin.options('/v1/admin/agents', c => {
  if (!matchAllowedOrigin(c.req.header('Origin') ?? null, c.env.ALLOWED_ORIGIN))
    return c.json({ error: 'Forbidden origin' }, 403);
  c.header('Access-Control-Allow-Headers', 'Authorization');
  c.header('Access-Control-Allow-Methods', 'GET, OPTIONS');
  c.header('Access-Control-Max-Age', '300');
  return c.body(null, 204);
});

agentAdmin.options('/v1/admin/agents/:id', c => {
  if (!matchAllowedOrigin(c.req.header('Origin') ?? null, c.env.ALLOWED_ORIGIN))
    return c.json({ error: 'Forbidden origin' }, 403);
  c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  c.header('Access-Control-Allow-Methods', 'PUT, DELETE, OPTIONS');
  c.header('Access-Control-Max-Age', '300');
  return c.body(null, 204);
});

/** The property picker must use actual agents.id values, not Firebase profile UIDs.
 * This is a staff-only catalog projection; it never creates or grants staff roles. */
agentAdmin.get('/v1/admin/agents', async c => {
  c.header('Cache-Control', 'private, no-store');
  const staff = await authorizePropertyStaff(c.env, c.req.header('Authorization'), true);
  if (!staff.ok) return c.json({ error: staff.error }, staff.status);
  const parsed = parseAgentListQuery(new URL(c.req.url).searchParams);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const { limit, cursor } = parsed;
  const rows = await drizzle(c.env.DB).select()
    .from(agents).where(cursor ? gt(agents.id, cursor) : undefined)
    .orderBy(asc(agents.id)).limit(limit + 1);
  const visible = rows.slice(0, limit);
  return c.json({
    data: visible.map(row => serializeAgent(row, true)),
    next_cursor: rows.length > limit ? visible.at(-1)!.id : null,
  });
});

agentAdmin.put('/v1/admin/agents/:id', async c => {
  const staff = await authorizeAgentWrite(c);
  if (!staff.ok) return c.json({ error: staff.error }, staff.status);
  const id = c.req.param('id');
  if (!validAgentId(id)) return c.json({ error: 'Invalid agent ID' }, 400);
  let raw: unknown;
  try {
    raw = await readBoundedJson(c.req.raw, MAX_AGENT_BODY_BYTES);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'JSON request too large') return c.json({ error: 'Agent payload too large' }, 413);
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }
  const parsed = parseAgentInput(raw, id);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const fields = parsed.fields;
  const db = drizzle(c.env.DB);
  const [existing] = await db.select({ id: agents.id, uid: agents.uid, createdAt: agents.createdAt })
    .from(agents).where(eq(agents.id, id)).limit(1);

  let linkedUid: string | null = existing?.uid ?? null;
  if (fields.userId) {
    const [profile] = await db.select({ uid: profiles.uid })
      .from(profiles).where(eq(profiles.uid, fields.userId)).limit(1);
    linkedUid = profile?.uid ?? null;
  }

  const now = new Date().toISOString();
  const mutation = existing
    ? db.update(agents).set({
        uid: linkedUid,
        name: fields.name,
        rank: fields.rank,
        title: fields.title,
        phone: fields.phone,
        lineId: fields.lineId,
        facebook: fields.facebook,
        email: fields.email,
        photoUrl: fields.photoUrl,
        bio: fields.bio,
        specialty: fields.specialty,
        zone: fields.zone,
        experienceYears: fields.experienceYears,
        closedDeals: fields.closedDeals,
        rating: fields.rating,
        languagesJson: fields.languagesJson,
        isPublic: fields.isPublic,
        updatedAt: now,
      }).where(eq(agents.id, id)).returning({ id: agents.id }).toSQL()
    : db.insert(agents).values({
        id,
        uid: linkedUid,
        name: fields.name,
        rank: fields.rank,
        title: fields.title,
        phone: fields.phone,
        lineId: fields.lineId,
        facebook: fields.facebook,
        email: fields.email,
        photoUrl: fields.photoUrl,
        bio: fields.bio,
        specialty: fields.specialty,
        zone: fields.zone,
        experienceYears: fields.experienceYears,
        closedDeals: fields.closedDeals,
        rating: fields.rating,
        languagesJson: fields.languagesJson,
        isPublic: fields.isPublic,
        createdAt: now,
        updatedAt: now,
      }).returning({ id: agents.id }).toSQL();

  await auditedMutation(c.env.DB, mutation, staff.uid, existing ? 'updated' : 'created', id, 'agent');
  const [saved] = await db.select().from(agents).where(eq(agents.id, id)).limit(1);
  return c.json({ data: serializeAgent(saved, true) }, existing ? 200 : 201);
});

agentAdmin.delete('/v1/admin/agents/:id', async c => {
  const staff = await authorizeAgentWrite(c);
  if (!staff.ok) return c.json({ error: staff.error }, staff.status);
  const id = c.req.param('id');
  if (!validAgentId(id)) return c.json({ error: 'Invalid agent ID' }, 400);
  const db = drizzle(c.env.DB);
  const mutation = db.delete(agents).where(eq(agents.id, id)).returning({ id: agents.id }).toSQL();
  const result = await auditedMutation(c.env.DB, mutation, staff.uid, 'deleted', id, 'agent');
  if (!result.results.length) return c.json({ error: 'Agent not found' }, 404);
  return c.json({ ok: true });
});

export default agentAdmin;
