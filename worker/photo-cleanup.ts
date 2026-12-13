const gracePeriod = 24 * 60 * 60 * 1000;
const batchSize = 1000;
// Two D1 requests and one R2 request per batch, within the free Worker limits.
const maxBatches = 15;

export async function cleanUpPhotos(db: D1Database, bucket: R2Bucket, now: number) {
  const retire = db.prepare(`DELETE FROM uploaded_photos WHERE id IN (
    SELECT p.id FROM uploaded_photos p WHERE p.unused_since <= ?
      AND NOT EXISTS (SELECT 1 FROM deck_photos WHERE photo_id = p.id)
    ORDER BY p.unused_since, p.id LIMIT ?
  )`).bind(now - gracePeriod, batchSize);
  const pending = db.prepare('SELECT id FROM pending_photo_deletions ORDER BY rowid LIMIT ?').bind(batchSize);

  for (let batch = 0; batch < maxBatches; batch++) {
    // The deletion trigger queues retired ids in the same D1 transaction.
    // A concurrent re-upload now gets a new id and a different R2 key.
    const [, { results }] = await db.batch<{ id: string }>([retire, pending]);
    if (!results.length) return;
    const ids = results.map(({ id }) => id);
    await bucket.delete(ids.map(id => id + '.webp'));
    // Repeating a delete is safe if R2 succeeded but this acknowledgement failed.
    await db.prepare('DELETE FROM pending_photo_deletions WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(ids)).run();
    if (ids.length < batchSize) return;
  }
}
