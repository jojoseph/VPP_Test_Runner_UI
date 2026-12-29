import { existsSync, renameSync } from 'node:fs';
import path from 'node:path';

/** The work folder must be on the same drive, so that moving a folder is instant. */
export function placesFor(folder: string) {
  const work = `${folder}.update`;
  return {
    work,
    staged: path.join(work, 'new'),
    oldPackages: path.join(work, 'old-packages'),
    previous: `${folder}.previous`,
  };
}

/** Repairs the project if the PC or the app stopped while folders were being moved. */
export function recoverScripts(folder: string): void {
  const { staged, oldPackages, previous } = placesFor(folder);
  if (!existsSync(folder) && existsSync(previous)) {
    const kept = path.join(previous, 'node_modules');
    const moved = path.join(staged, 'node_modules');
    if (!existsSync(kept) && existsSync(moved)) renameSync(moved, kept);
    renameSync(previous, folder);
  }
  const packages = path.join(folder, 'node_modules');
  if (!existsSync(packages) && existsSync(oldPackages)) renameSync(oldPackages, packages);
}
