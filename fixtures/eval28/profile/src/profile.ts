import { invoke } from "@plasma-media/kiln";

export type ProfileArgs = { name: string; email: string };
export type SaveFailure = { message: string };
export type SaveOutcome = { ok: true; id: string } | { ok: false; message: string };

export async function saveProfile(name: string, email: string): Promise<SaveOutcome> {
  const reply = await invoke<ProfileArgs, string, SaveFailure>("profile.save", { name, email });
  switch (reply.tag) {
    case "ok":
      return { ok: true, id: reply.value };
    case "error":
      return { ok: false, message: reply.error.message };
    case "bridge-error":
      return { ok: false, message: reply.error.message };
  }
}
