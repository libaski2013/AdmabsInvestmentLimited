// Fleet Tracking — read-only view of Admabs vehicles from Babstech Tracking.
//
// Babstech issues an integration key that is locked to the Admabs company: it can
// only read Admabs's own vehicles, positions, trips and alerts. The key lives in
// this server's environment and never reaches a browser. Every request here first
// checks the Admabs user's `fleet.view` permission (super_admin always has it).
//
//   TRACKING_URL      default https://babstechtrackingsystem-production.up.railway.app
//   TRACKING_API_KEY  btsk_... from Babstech → Companies → Admabs → Integrations

import User from '../models/User.js';

const DEFAULT_URL = 'https://babstechtrackingsystem-production.up.railway.app';
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const ISO = value => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value));

function trackingConfig() {
  const url = String(process.env.TRACKING_URL || DEFAULT_URL).trim().replace(/\/+$/, '');
  const key = String(process.env.TRACKING_API_KEY || '').trim();
  return { url, key, configured: /^btsk_[A-Za-z0-9_-]{20,}$/.test(key) && /^https?:\/\//.test(url) };
}

async function tracking(path, reply) {
  const { url, key, configured } = trackingConfig();
  if (!configured) return reply.code(503).send({ error: 'Fleet tracking is not connected yet. Ask the system owner to add the Babstech integration key.' });
  let response;
  try {
    response = await fetch(url + path, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  } catch {
    return reply.code(502).send({ error: 'Babstech Tracking could not be reached. Try again shortly.' });
  }
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) return reply.code(502).send({ error: 'The Babstech integration key was rejected (revoked or company disabled).' });
  if (!response.ok) return reply.code(response.status === 404 ? 404 : 502).send({ error: body.error || 'Babstech Tracking returned an error' });
  return body;
}

const range = query => {
  const params = new URLSearchParams();
  if (ISO(query.from)) params.set('from', new Date(query.from).toISOString());
  if (ISO(query.to)) params.set('to', new Date(query.to).toISOString());
  const text = params.toString();
  return text ? `?${text}` : '';
};

export default async function fleetRoutes(fastify) {
  // Re-check the account on every request, so removing the permission or disabling
  // the user takes effect immediately rather than when their login expires.
  const stillAllowed = async (request, reply) => {
    const account = await User.findById(request.user.id).select('role permissions active').lean();
    if (!account?.active || (account.role !== 'super_admin' && !(account.permissions || []).includes('fleet.view'))) {
      return reply.code(403).send({ error: 'You do not have permission to view the fleet' });
    }
  };
  const view = { preHandler: [fastify.authenticate, fastify.requirePermission('fleet.view'), stillAllowed] };

  fastify.get('/api/fleet/status', view, async () => {
    const { configured, url } = trackingConfig();
    return { configured, provider: 'Babstech Tracking', url };
  });
  fastify.get('/api/fleet/overview', view, (req, reply) => tracking('/api/overview', reply));
  fastify.get('/api/fleet/devices', view, (req, reply) => tracking('/api/devices', reply));
  fastify.get('/api/fleet/alerts', view, (req, reply) => tracking(`/api/alerts${req.query?.open === '1' ? '?open=1' : ''}`, reply));
  fastify.get('/api/fleet/asset-types', view, (req, reply) => tracking('/api/asset-types', reply));
  fastify.get('/api/fleet/geofences', view, (req, reply) => tracking('/api/geofences', reply));
  fastify.get('/api/fleet/map-config', view, async (req, reply) => {
    const config = await tracking('/api/map-config', reply);
    if (reply.sent) return;
    // Google Maps keys are browser keys by design (restricted to allowed websites in
    // Google Cloud), exactly as Babstech Tracking sends them to its own map.
    return { street: config.street, streetAttribution: config.streetAttribution, googleKey: config.googleKey || '', googleMapId: config.googleMapId || '' };
  });
  fastify.get('/api/fleet/devices/:id', view, (req, reply) => {
    if (!ID.test(req.params.id)) return reply.code(400).send({ error: 'Invalid vehicle' });
    return tracking(`/api/devices/${req.params.id}`, reply);
  });
  fastify.get('/api/fleet/devices/:id/:kind', view, (req, reply) => {
    const { id, kind } = req.params;
    if (!ID.test(id) || !['history', 'trips'].includes(kind)) return reply.code(400).send({ error: 'Invalid request' });
    return tracking(`/api/devices/${id}/${kind}${range(req.query || {})}`, reply);
  });
}
