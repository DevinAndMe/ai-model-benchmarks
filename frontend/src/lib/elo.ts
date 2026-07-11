// Elo standings for head-to-head votes. Pure and client-safe.
//
// Ratings are per MODEL (not per run): a vote between two runs is scored as a
// game between the two models that produced them. Standings are recomputed by
// replaying votes in the order they were cast (K=32, start 1000) — nothing is
// stored, so deleting a run or undoing a vote can never leave a stale rating.

export type EloGame = {
  modelA: string;
  modelB: string;
  winner: "A" | "B" | "tie";
};

export type EloStanding = {
  model: string;
  rating: number;
  wins: number;
  losses: number;
  ties: number;
  games: number;
};

export const ELO_START = 1000;
export const ELO_K = 32;

export function computeElo(games: EloGame[]): EloStanding[] {
  const table = new Map<string, EloStanding>();
  const get = (model: string): EloStanding => {
    let s = table.get(model);
    if (!s) {
      s = { model, rating: ELO_START, wins: 0, losses: 0, ties: 0, games: 0 };
      table.set(model, s);
    }
    return s;
  };

  for (const g of games) {
    // A same-model pairing carries no ranking information.
    if (g.modelA === g.modelB) continue;
    const a = get(g.modelA);
    const b = get(g.modelB);

    const expectedA = 1 / (1 + Math.pow(10, (b.rating - a.rating) / 400));
    const scoreA = g.winner === "A" ? 1 : g.winner === "tie" ? 0.5 : 0;

    a.rating += ELO_K * (scoreA - expectedA);
    b.rating += ELO_K * (1 - scoreA - (1 - expectedA));

    a.games++;
    b.games++;
    if (g.winner === "A") {
      a.wins++;
      b.losses++;
    } else if (g.winner === "B") {
      b.wins++;
      a.losses++;
    } else {
      a.ties++;
      b.ties++;
    }
  }

  return Array.from(table.values()).sort((x, y) => y.rating - x.rating);
}
