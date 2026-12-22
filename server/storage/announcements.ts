import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { announcements, announcementReads, type AnnouncementInput } from "@shared/schema";
import { db } from "./db";

const LIST_LIMIT = 50;

/** Newest first, with the read state of one user. */
export function listAnnouncements(userId: string) {
  return db.select({
    id: announcements.id,
    title: announcements.title,
    content: announcements.content,
    createdAt: announcements.createdAt,
    read: sql<boolean>`${isNotNull(announcementReads.userId)}`,
  })
    .from(announcements)
    .leftJoin(announcementReads, and(
      eq(announcementReads.announcementId, announcements.id),
      eq(announcementReads.userId, userId),
    ))
    .orderBy(desc(announcements.createdAt), desc(announcements.id))
    .limit(LIST_LIMIT);
}

/** Returns false when the announcement does not exist. Repeated reads are ignored. */
export async function markAnnouncementRead(announcementId: string, userId: string): Promise<boolean> {
  const [found] = await db.select({ id: announcements.id }).from(announcements).where(eq(announcements.id, announcementId));
  if (!found) return false;
  await db.insert(announcementReads).values({ announcementId, userId }).onConflictDoNothing();
  return true;
}

export async function createAnnouncement(input: AnnouncementInput, createdBy: string) {
  const [created] = await db.insert(announcements).values({ ...input, createdBy }).returning();
  return created;
}

export async function updateAnnouncement(id: string, input: AnnouncementInput) {
  const [updated] = await db.update(announcements)
    .set({ ...input, updatedAt: sql`CURRENT_TIMESTAMP` })
    .where(eq(announcements.id, id))
    .returning();
  return updated;
}

export async function deleteAnnouncement(id: string): Promise<boolean> {
  const deleted = await db.delete(announcements).where(eq(announcements.id, id)).returning({ id: announcements.id });
  return deleted.length > 0;
}
