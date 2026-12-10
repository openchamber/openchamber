import { z } from "zod";

export const FS_HOME_ROUTE = "/api/fs/home"

const fsAbsolutePathSchema = z.string().trim().regex(/^(?:\/|[A-Za-z]:[\\/]|\\\\)/)
const fsHomeResponseSchema = z.object({
  home: fsAbsolutePathSchema,
  chatsRoot: fsAbsolutePathSchema.optional(),
  canonicalChatsRoot: fsAbsolutePathSchema.optional(),
  canonicalLegacyChatsRoot: fsAbsolutePathSchema.optional(),
})

export type FilesystemHomeInfo = z.infer<typeof fsHomeResponseSchema>;

export async function readFilesystemHomeInfo(request: typeof fetch): Promise<FilesystemHomeInfo> {
  const response = await request(FS_HOME_ROUTE, {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
  })
  if (!response.ok) {
    throw new Error(`Failed to resolve the chats root (${response.status})`)
  }
  return fsHomeResponseSchema.parse(await response.json())
}
