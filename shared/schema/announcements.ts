import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, primaryKey, index } from "drizzle-orm/pg-core";
import { z } from "zod";
import { users } from "./users";

// Administrator notices shown under the notification icon.
export const announcements = pgTable("announcements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: varchar("title", { length: 200 }).notNull(),
  content: text("content").notNull(),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_announcements_created_at").on(table.createdAt),
]);

export const announcementReads = pgTable("announcement_reads", {
  announcementId: varchar("announcement_id").notNull().references(() => announcements.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  readAt: timestamp("read_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  primaryKey({ columns: [table.announcementId, table.userId] }),
]);

export const announcementInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(5000),
});

export type AnnouncementInput = z.infer<typeof announcementInputSchema>;
export type Announcement = typeof announcements.$inferSelect;
/** API shape: dates are ISO strings after JSON serialization. */
export type AnnouncementItem = { id: string; title: string; content: string; createdAt: string; read: boolean };
