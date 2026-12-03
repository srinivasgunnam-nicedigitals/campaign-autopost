import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const FRAMES = 8;
const LIMIT = { timeout: 60_000 };

/** Eight still frames spread over the video. Empty when ffmpeg is missing or cannot read it. */
export async function extractFrames(video: Buffer): Promise<Buffer[]> {
  const dir = await mkdtemp(join(tmpdir(), 'cap-frames-'));
  try {
    const input = join(dir, 'in.mp4');
    await writeFile(input, video);
    const probe = await run(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', input],
      LIMIT,
    );
    const seconds = Number(probe.stdout.trim()) || FRAMES;
    await run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        input,
        '-vf',
        `fps=${FRAMES / seconds},scale=768:-2`,
        '-frames:v',
        String(FRAMES),
        join(dir, 'f%02d.jpg'),
      ],
      LIMIT,
    );
    const names = (await readdir(dir)).filter((n) => n.endsWith('.jpg')).sort();
    return await Promise.all(names.map((n) => readFile(join(dir, n))));
  } catch {
    return [];
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
