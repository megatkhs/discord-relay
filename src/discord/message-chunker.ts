export const DISCORD_MAX_MESSAGE_LENGTH = 2000;

export function chunkMessage(
  content: string,
  maxLength: number = DISCORD_MAX_MESSAGE_LENGTH
): string[] {
  if (content.length === 0) {
    return [];
  }
  if (content.length <= maxLength) {
    return [content];
  }

  const chunks: string[] = [];
  let remaining = content;

  while (remaining.length > maxLength) {
    // Include index maxLength so a separator immediately after maxLength chars can be used cleanly.
    const window = remaining.slice(0, maxLength + 1);
    const newlineIndex = window.lastIndexOf("\n");

    if (newlineIndex > 0) {
      chunks.push(remaining.slice(0, newlineIndex));
      remaining = remaining.slice(newlineIndex + 1);
      continue;
    }

    const spaceIndex = window.lastIndexOf(" ");
    if (spaceIndex > 0) {
      chunks.push(remaining.slice(0, spaceIndex));
      remaining = remaining.slice(spaceIndex + 1);
      continue;
    }

    chunks.push(remaining.slice(0, maxLength));
    remaining = remaining.slice(maxLength);
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }

  return chunks;
}
