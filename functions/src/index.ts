// ============================================================================
// index.ts – Główny punkt wejścia Cloud Functions
// Eksportuje wszystkie endpointy z modułów:
//   admin, views, profile, modals
// bootstrap musi być pierwszym importem: ustawia region europe-west1
// zanim którykolwiek moduł wywoła onCall / onRequest.
// ============================================================================

import "./bootstrap.js";

// ─── Admin ───────────────────────────────────────────────────────────────────
export {
  // panel.ts
  confirmMatchResult,
  awardWalkover,
  // players.ts
  verifyPlayer,
  mergeAccounts,
  registerNewPlayer,
  approveWaitlistPlayer,
  // settings.ts
  updateDivisionSettings,
  updateLeagueSettings,
  updateRules,
  manageReferees,
  // social.ts
  createNews,
  toggleNewsVisibility,
  createPoll,
  // actions.ts
  approveMatchResult,
  rejectMatchResult,
  verifyPlayerFeature,
  deletePlayerDefinitively,
  assignPlayerToDivision,
  kickPlayer,
  replacePlayer,
  restoreHeldPlayer,
  eraseHeldPlayer,
  handleExceptionRequest,
  massAssignPlayers,
  loadGroupDrawDrafts,
  saveGroupDrawDraft,
  saveNextSeasonGroupDraw,
  // actions.ts – migracja z admin.js
  saveLeagueLevel,
  deleteLeagueLevel,
  adminSaveMatchResult,
  addSinglePlayer,
  deletePlayerAdmin,
  saveNewsAdmin,
  deleteNewsAdmin,
  updateGlobalSettings,
  forceMatchDateAdmin,
  archiveCurrentSeason,
  backfillArchiveTables,
  setDoubleWalkoverAdmin,
  adminAwardCupWalkover,
  // cupActions.ts
  setCupStatusAdmin,
  // rewardsActions.ts
  runArcheologAdmin,
  backfillPlayerAchievements,
  // actions.ts – ciąg dalszy migracji z admin.js
  manageAdminEmails,
  linkAdminProfile,
  generatePlayoffsAdmin,
  deletePlayoffMatchAdmin,
  manageSummerLeagueSettings,
  generateSummerSchedule,
  removeSummerLeaguePlayer,
  replaceSummerLeaguePlayer,
  // adminFunctions.ts
  addPenalty,
  removePenalty,
  sendPlayerNotification,
  generateSummerGroups,
  replacePlayerWithHistory,
  updateSummerLeagueStatus,
  updateSocialStats,
  updateScheduleDates,
  generateLeagueSchedule,
  generateCupGroupStage,
  generateCupKnockoutStage,
} from "./admin/index.js";

// ─── Views ───────────────────────────────────────────────────────────────────
export {
  getHomeData,
  getDivisionTable,
  getSchedule,
  getCupData,
  getPlayersList,
  getArchiveData,
  listArchiveSeasons,
} from "./views/index.js";

// ─── Profile ─────────────────────────────────────────────────────────────────
export {
  getPlayerProfile,
  getPlayerStats,
  getPlayerSchedule,
  bookMatch,
  updateVacation,
  enrollForNextSeason,
  updateProfile,
  joinCup,
  submitVerification,
  updateAvatar,
} from "./profile/index.js";

// ─── Matches ─────────────────────────────────────────────────────────────────
export {
  proposeMatchDate,
  respondToMatchDate,
  submitMatchResult,
} from "./matches/index.js";

// ─── Modals ──────────────────────────────────────────────────────────────────
export {
  getModalData,
} from "./modals/index.js";

// ─── Polls ───────────────────────────────────────────────────────────────────
export {
  submitPollVote,
} from "./polls/index.js";

// ─── Liga Lato (izolowany węzeł /summer_league) ──────────────────────────────
export { registerForSummerLeague, proposeSummerMatchDate, respondToSummerMatchDate, submitSummerMatchResult, approveSummerMatchResult, rejectSummerMatchResult, adminSaveSummerProtocol } from "./summer_league/actions.js";

export {
  joinDivisionZero,
  createDivisionZeroMatch,
  getDivisionZeroTable,
  getDivisionZeroSchedule,
  promoteFromDivisionZero,
} from "./division0/actions.js";
export { getSummerPlayerStats } from "./summer_league/stats.js";