// claude.ai のページとして開いたときに、ページの側が用意するもの

/** Claude に文面を渡して、答えの文字を受け取る。onText は、途中までの答えが届くたびに呼ばれる */
export type Sample = (
  prompt: string,
  options: { cache: boolean; signal: AbortSignal; onText: (so: { text: string }) => void },
) => Promise<{ text: string }>;
export interface Downloads {
  save(file: { filename: string; data: Blob }): Promise<unknown>;
}

declare global {
  interface Window {
    claude?: {
      use?(name: 'downloads'): Promise<Downloads | null>;
      use?(name: 'sample'): Promise<Sample | null>;
    };
  }
}

/** しくじりの種類。付いていなければ undefined */
export const codeOf = (e: unknown): string | undefined => (e as { code?: string } | null | undefined)?.code;
export const messageOf = (e: unknown): string => (e as Error | null | undefined)?.message ?? String(e);

/** 手元ではなく、どこかに置いたものを開いているか */
export const hosted = (): boolean => !['localhost', '127.0.0.1'].includes(location.hostname);
