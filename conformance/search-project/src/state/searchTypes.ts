export type Origin = { from?: string };
export interface Paged { page?: number }
export type HomeSearch = Origin & Paged & {
  flag?: boolean;
  "a-b"?: string;
  class?: string;
  object?: string | undefined;
  __proto__?: string;
};
