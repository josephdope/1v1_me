import { CLOUD_CONFIG } from './cloudConfig.js';
import { createBaselineProfile, packProfileForSync } from '../ai/profile.js';
import { computeEntryRankMetrics } from '../ai/leaderboard.js';
import { normalizeWeaponId } from '../sim/constants.js';

/**
 * Lightweight, zero-dependency Supabase PostgREST client for the Global Echo Bot Leaderboard.
 * Automatically falls back to local-only mode if CLOUD_CONFIG is blank or the user is offline.
 */
export class CloudLeaderboardClient {
  constructor(config = CLOUD_CONFIG) {
    this.url = String(config?.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    this.anonKey = String(config?.SUPABASE_ANON_KEY || '').trim();
    this.table = config?.TABLE || 'echo_bots';
    this.lastSyncAt = 0;
    this.lastCount = 0;
    this.lastError = '';
  }

  isConfigured() {
    return Boolean(this.url && this.url.startsWith('https://') && this.anonKey.length >= 16);
  }

  _headers(extra = {}) {
    return {
      apikey: this.anonKey,
      Authorization: `Bearer ${this.anonKey}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  async _fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        ...options,
        signal: ctrl ? ctrl.signal : undefined,
      });
      return res;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Fetch top global Echo Bots from Supabase.
   */
  async fetchBots(limit = 200) {
    if (!this.isConfigured()) return { ok: false, unconfigured: true, entries: [] };
    try {
      const endpoint =
        `${this.url}/rest/v1/${encodeURIComponent(this.table)}` +
        `?select=id,name,owner,elo,duel_wins,duel_losses,composite_rating,profile,updated_at` +
        `&order=composite_rating.desc&limit=${Math.max(1, Math.min(500, limit))}`;
      const res = await this._fetchWithTimeout(endpoint, {
        method: 'GET',
        headers: this._headers(),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        this.lastError = `HTTP ${res.status}${errText ? ': ' + errText.slice(0, 80) : ''}`;
        return { ok: false, error: this.lastError, entries: [] };
      }
      const rows = await res.json();
      const entries = (Array.isArray(rows) ? rows : [])
        .filter((r) => r && typeof r.id === 'string' && r.profile && typeof r.profile === 'object')
        .map((r) => {
          const base = createBaselineProfile(r.name || 'ECHO-BOT', r.owner || 'Player');
          const cleanProf = {
            ...base,
            ...r.profile,
            id: r.id,
            botName: String(r.name || r.profile.botName || 'ECHO-BOT').slice(0, 16).toUpperCase(),
            trainerName: String(r.owner || r.profile.trainerName || 'Player').slice(0, 16),
            preferredWeapon: normalizeWeaponId(r.profile.preferredWeapon),
          };
          return {
            id: r.id,
            name: cleanProf.botName,
            owner: cleanProf.trainerName,
            source: 'global',
            elo: Math.max(700, Math.min(2500, Number(r.elo) || 1000)),
            duelWins: Math.max(0, Number(r.duel_wins) || 0),
            duelLosses: Math.max(0, Number(r.duel_losses) || 0),
            profile: cleanProf,
            updatedAt: r.updated_at ? Date.parse(r.updated_at) || Date.now() : Date.now(),
          };
        });
      this.lastSyncAt = Date.now();
      this.lastCount = entries.length;
      this.lastError = '';
      return { ok: true, entries };
    } catch (err) {
      this.lastError = err?.name === 'AbortError' ? 'Sync timed out' : (err?.message || 'Network error');
      return { ok: false, error: this.lastError, entries: [] };
    }
  }

  /**
   * Upsert a single Echo Bot entry (skips built-in benchmark rivals).
   */
  async upsertBotEntry(entry) {
    if (!this.isConfigured() || !entry || !entry.id || !entry.profile) return { ok: false };
    if (entry.id.startsWith('rival_')) return { ok: true, skipped: true };

    const metrics = computeEntryRankMetrics(entry);
    const compactProfile = packProfileForSync(entry.profile);
    const row = {
      id: String(entry.id).slice(0, 64),
      name: String(entry.name || entry.profile.botName || 'ECHO-BOT').trim().slice(0, 24).toUpperCase() || 'ECHO-BOT',
      owner: String(entry.owner || entry.profile.trainerName || 'Player').trim().slice(0, 24) || 'Player',
      elo: Math.max(500, Math.min(2500, Math.round(entry.elo || 1000))),
      duel_wins: Math.max(0, Math.round(entry.duelWins || 0)),
      duel_losses: Math.max(0, Math.round(entry.duelLosses || 0)),
      composite_rating: Math.round(metrics.compositeRating || 100),
      profile: compactProfile,
      updated_at: new Date().toISOString(),
    };

    try {
      const endpoint = `${this.url}/rest/v1/${encodeURIComponent(this.table)}?on_conflict=id`;
      const res = await this._fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: this._headers({
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(row),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        this.lastError = `Upload HTTP ${res.status}${errText ? ': ' + errText.slice(0, 80) : ''}`;
        return { ok: false, error: this.lastError };
      }
      this.lastError = '';
      return { ok: true };
    } catch (err) {
      this.lastError = err?.name === 'AbortError' ? 'Upload timed out' : (err?.message || 'Network error');
      return { ok: false, error: this.lastError };
    }
  }
}
