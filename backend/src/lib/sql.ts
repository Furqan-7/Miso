/** Text to look for with (i)like, so a typed % or _ means itself. */
export const likeText = (s: string) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;
