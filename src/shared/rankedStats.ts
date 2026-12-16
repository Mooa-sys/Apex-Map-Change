export type RankedStatsData = {
  /** Master or above, including the tracked Predators. */
  masterPlayers: number;
  predatorPlayers: number;
  predatorCutoffRp: number;
  fetchedAt: string;
};

export type RankedStatsResponse = {
  data: RankedStatsData | null;
  isStale: boolean;
};
