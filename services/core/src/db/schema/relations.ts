import { relations } from 'drizzle-orm';
import {
  authorities,
  authorityRegencies,
  kecamatans,
  provinces,
  regencies,
} from './master.js';
import {
  reportAuthorities,
  reportCategories,
  reportFrames,
  reportRawIntakes,
  reports,
  reportSources,
} from './reports.js';
import {
  auditLogs,
  citizenContributions,
  officialResponses,
  sessions,
  slaEscalations,
  users,
} from './governance.js';

export const provincesRelations = relations(provinces, ({ many }) => ({
  regencies: many(regencies),
  reports: many(reports),
}));

export const regenciesRelations = relations(regencies, ({ one, many }) => ({
  province: one(provinces, {
    fields: [regencies.provinceId],
    references: [provinces.id],
  }),
  kecamatans: many(kecamatans),
  authorityRegencies: many(authorityRegencies),
  reports: many(reports),
  auditLogs: many(auditLogs),
}));

export const kecamatansRelations = relations(kecamatans, ({ one, many }) => ({
  regency: one(regencies, {
    fields: [kecamatans.regencyId],
    references: [regencies.id],
  }),
  reports: many(reports),
}));

export const authoritiesRelations = relations(authorities, ({ many }) => ({
  authorityRegencies: many(authorityRegencies),
  reportAuthorities: many(reportAuthorities),
  users: many(users),
  officialResponses: many(officialResponses),
  slaEscalations: many(slaEscalations),
}));

export const authorityRegenciesRelations = relations(
  authorityRegencies,
  ({ one }) => ({
    authority: one(authorities, {
      fields: [authorityRegencies.authorityId],
      references: [authorities.id],
    }),
    regency: one(regencies, {
      fields: [authorityRegencies.regencyId],
      references: [regencies.id],
    }),
  }),
);

export const reportsRelations = relations(reports, ({ one, many }) => ({
  province: one(provinces, {
    fields: [reports.provinceId],
    references: [provinces.id],
  }),
  regency: one(regencies, {
    fields: [reports.regencyId],
    references: [regencies.id],
  }),
  kecamatan: one(kecamatans, {
    fields: [reports.kecamatanId],
    references: [kecamatans.id],
  }),
  categories: many(reportCategories),
  authorities: many(reportAuthorities),
  sources: many(reportSources),
  frames: many(reportFrames),
  rawIntakes: many(reportRawIntakes),
  officialResponses: many(officialResponses),
  citizenContributions: many(citizenContributions),
  slaEscalations: many(slaEscalations),
  auditLogs: many(auditLogs),
}));

export const reportCategoriesRelations = relations(
  reportCategories,
  ({ one }) => ({
    report: one(reports, {
      fields: [reportCategories.reportId],
      references: [reports.id],
    }),
  }),
);

export const reportAuthoritiesRelations = relations(
  reportAuthorities,
  ({ one }) => ({
    report: one(reports, {
      fields: [reportAuthorities.reportId],
      references: [reports.id],
    }),
    authority: one(authorities, {
      fields: [reportAuthorities.authorityId],
      references: [authorities.id],
    }),
  }),
);

export const reportSourcesRelations = relations(reportSources, ({ one }) => ({
  report: one(reports, {
    fields: [reportSources.reportId],
    references: [reports.id],
  }),
}));

export const reportRawIntakesRelations = relations(
  reportRawIntakes,
  ({ one, many }) => ({
    report: one(reports, {
      fields: [reportRawIntakes.reportId],
      references: [reports.id],
    }),
    frames: many(reportFrames),
  }),
);

export const reportFramesRelations = relations(reportFrames, ({ one }) => ({
  report: one(reports, {
    fields: [reportFrames.reportId],
    references: [reports.id],
  }),
  rawIntake: one(reportRawIntakes, {
    fields: [reportFrames.rawIntakeId],
    references: [reportRawIntakes.id],
  }),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  authority: one(authorities, {
    fields: [users.authorityId],
    references: [authorities.id],
  }),
  sessions: many(sessions),
  officialResponses: many(officialResponses),
  reviewedContributions: many(citizenContributions),
  auditLogs: many(auditLogs),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const officialResponsesRelations = relations(
  officialResponses,
  ({ one }) => ({
    report: one(reports, {
      fields: [officialResponses.reportId],
      references: [reports.id],
    }),
    authority: one(authorities, {
      fields: [officialResponses.authorityId],
      references: [authorities.id],
    }),
    responderUser: one(users, {
      fields: [officialResponses.responderUserId],
      references: [users.id],
    }),
  }),
);

export const citizenContributionsRelations = relations(
  citizenContributions,
  ({ one }) => ({
    report: one(reports, {
      fields: [citizenContributions.reportId],
      references: [reports.id],
    }),
    reviewedByUser: one(users, {
      fields: [citizenContributions.reviewedByUserId],
      references: [users.id],
    }),
  }),
);

export const slaEscalationsRelations = relations(slaEscalations, ({ one }) => ({
  report: one(reports, {
    fields: [slaEscalations.reportId],
    references: [reports.id],
  }),
  authority: one(authorities, {
    fields: [slaEscalations.authorityId],
    references: [authorities.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actorUser: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id],
  }),
  report: one(reports, {
    fields: [auditLogs.reportId],
    references: [reports.id],
  }),
  regency: one(regencies, {
    fields: [auditLogs.regencyId],
    references: [regencies.id],
  }),
}));
