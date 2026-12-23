'use client';

import { authorizedFetch } from './apiClient';

// Type-only: the shapes are declared once, beside the server formula, and
// nothing from that module reaches the browser bundle
import type { GemAction, GemBreakdown, LeaderboardEntry } from './server/gems';

export type { GemAction, LeaderboardEntry };

export async function computeGemCount(): Promise<GemBreakdown> {
  const response = await authorizedFetch('/api/gems?action=mine');
  if (!response.ok) {
    throw new Error(`Failed to load gems: ${response.status}`);
  }
  return response.json();
}

export async function getLeaderboard(): Promise<LeaderboardEntry[]> {
  const response = await authorizedFetch('/api/gems?action=leaderboard');
  if (!response.ok) {
    throw new Error(`Failed to load leaderboard: ${response.status}`);
  }
  return response.json();
}

export interface ShieldGemResult {
  awarded: boolean;
  earnedToday: number;
  capReached: boolean;
}

/** Claims the gem for catching a green shield on the home page */
export async function catchShieldGem(): Promise<ShieldGemResult> {
  const response = await authorizedFetch('/api/gems', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'shieldGem' }),
  });
  if (!response.ok) throw new Error(`Failed to claim gem: ${response.status}`);
  return response.json();
}

export interface ShieldGemStatus {
  earnedToday: number;
  capReached: boolean;
}

/** Where they stand on shields: the day's count, and the semester's cap */
export async function getShieldsToday(): Promise<ShieldGemStatus> {
  const response = await authorizedFetch('/api/gems?action=shieldsToday');
  if (!response.ok) throw new Error(`Failed to load shield count: ${response.status}`);
  const body = await response.json();
  return {
    earnedToday: body.earnedToday ?? 0,
    capReached: Boolean(body.capReached),
  };
}
