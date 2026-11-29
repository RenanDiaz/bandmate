import { supabase } from "../lib/supabaseClient";
import { canUserEditContent } from "./bandMembersService";
import { PermissionError } from "./permissionError";

const BUCKET_NAME = "sheet-music";
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB

/**
 * Storage path of a sheet music file: `{bandId}/{songId}/{id}.pdf`, or
 * `{bandId}/{songId}/{id}-{version}.pdf` for a replaced file. A replacement
 * always gets a new path: the offline store keys files by path and the update
 * check compares `file_url`, so overwriting a path in place would leave every
 * offline copy with the old PDF (docs/specs/sheet-music-management.md §2.1).
 */
export function sheetMusicPath(bandId: number, songId: string, id: string, version?: string): string {
  return `${bandId}/${songId}/${id}${version ? `-${version}` : ""}.pdf`;
}

/** 8 random hex characters for a replaced file's path. */
export function newFileVersion(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Rejects a file that isn't a PDF or is over the size limit. */
export function validateSheetMusicFile(file: File): void {
  if (file.type !== "application/pdf") {
    throw new Error("Only PDF files are allowed");
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new Error("File size exceeds 50MB limit");
  }
}

/**
 * Uploads a PDF to `path` in the band's folder. Never overwrites: a path is
 * written once (see `sheetMusicPath`).
 */
export async function uploadSheetMusicFile(file: File, bandId: number, path: string): Promise<void> {
  validateSheetMusicFile(file);

  const hasPermission = await canUserEditContent(bandId);
  if (!hasPermission) {
    throw new PermissionError("song_sheet_music.upload");
  }

  const { error } = await supabase.storage.from(BUCKET_NAME).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: "application/pdf",
  });

  if (error) {
    console.error("Upload error:", error);
    throw new Error(`Failed to upload file: ${error.message}`);
  }
}

/**
 * Copies a file inside the bucket, server-side (nothing goes through the
 * device). Storage checks SELECT on `fromPath` and INSERT on `toPath`, so the
 * caller must be a member of the source band and an editor of the target's
 * (docs/specs/copy-songs-between-bands.md §2.14). `toPath` must be new.
 */
export async function copySheetMusicFile(fromPath: string, toPath: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET_NAME).copy(fromPath, toPath);
  if (error) throw new Error(`Failed to copy file: ${error.message}`);
}

/** Removes a file and only logs a failure: an orphaned object costs storage, nothing else. */
export async function removeSheetMusicFileQuietly(path: string): Promise<void> {
  if (!path) return;
  try {
    const { error } = await supabase.storage.from(BUCKET_NAME).remove([path]);
    if (error) console.warn("Could not remove sheet music file:", path, error);
  } catch (err) {
    console.warn("Could not remove sheet music file:", path, err);
  }
}

/**
 * Gets a signed URL for a sheet music file
 */
export async function getSheetMusicUrl(filePath: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(BUCKET_NAME)
    .createSignedUrl(filePath, 60 * 60 * 24 * 365); // 1 year

  if (error) {
    throw new Error(`Failed to get file URL: ${error.message}`);
  }

  return data.signedUrl;
}

/**
 * A short-lived signed URL for downloading a file into the offline store
 * (offlineSetlistService). Rejects with the storage error as is (its `status`
 * tells not-found from forbidden).
 */
export async function createSheetMusicDownloadUrl(filePath: string, expiresInSeconds = 600): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET_NAME).createSignedUrl(filePath, expiresInSeconds);
  if (error) throw error;
  return data.signedUrl;
}

/**
 * Sizes of the files in one storage folder ("{bandId}/{songId}"), keyed by
 * full path; null when the listing gave no size. Used to size an offline
 * download before it starts (spec C7): song_sheet_music has no size column.
 */
export async function listSheetMusicFolderSizes(folder: string): Promise<Record<string, number | null>> {
  const { data, error } = await supabase.storage.from(BUCKET_NAME).list(folder, { limit: 1000 });
  if (error) throw error;
  const sizes: Record<string, number | null> = {};
  for (const file of data ?? []) {
    const size = (file.metadata as { size?: unknown } | null)?.size;
    sizes[`${folder}/${file.name}`] = typeof size === "number" ? size : null;
  }
  return sizes;
}

/**
 * Deletes a sheet music file from storage
 */
export async function deleteSheetMusicFile(filePath: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET_NAME).remove([filePath]);

  if (error) {
    console.error("Delete error:", error);
    throw new Error(`Failed to delete file: ${error.message}`);
  }
}

/**
 * Deletes all sheet music files for a song
 */
export async function deleteAllSheetMusicForSong(
  bandId: number,
  songId: string
): Promise<void> {
  const folderPath = `${bandId}/${songId}`;

  // List all files in the folder
  const { data: files, error: listError } = await supabase.storage
    .from(BUCKET_NAME)
    .list(folderPath);

  if (listError) {
    console.error("List error:", listError);
    throw new Error(`Failed to list files: ${listError.message}`);
  }

  if (files && files.length > 0) {
    const filePaths = files.map((file) => `${folderPath}/${file.name}`);
    const { error: deleteError } = await supabase.storage
      .from(BUCKET_NAME)
      .remove(filePaths);

    if (deleteError) {
      console.error("Delete error:", deleteError);
      throw new Error(`Failed to delete files: ${deleteError.message}`);
    }
  }
}
