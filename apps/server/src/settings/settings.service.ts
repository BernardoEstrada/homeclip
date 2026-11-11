import { Inject, Injectable } from '@nestjs/common';
import { DEFAULT_SETTINGS, type Settings, settingsSchema } from '@homeclip/shared';
import { DATABASE, type Database } from '../db/database.js';

/** Profile-level text (SPEC §7), stored as key/value rows with defaults. */
@Injectable()
export class SettingsService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async get(): Promise<Settings> {
    const { db, t } = this.database;
    const rows = await db.select().from(t.settings);
    const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const merged = { ...DEFAULT_SETTINGS, ...stored };
    const parsed = settingsSchema.safeParse(merged);
    return parsed.success ? parsed.data : { ...DEFAULT_SETTINGS };
  }

  async update(input: Settings): Promise<Settings> {
    const { db, t } = this.database;
    await db.transaction(async (tx) => {
      for (const [key, value] of Object.entries(input)) {
        await tx.insert(t.settings).values({ key, value }).onConflictDoUpdate({ target: t.settings.key, set: { value } });
      }
    });
    return this.get();
  }
}
