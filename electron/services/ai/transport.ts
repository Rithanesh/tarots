export interface GenerateRequest { id: string; prompt: string; system: string; schema?: unknown; temperature: number; maxTokens: number }
export interface InferenceTransport {
  load(modelPath: string, opts: { threads: number; contextLength: number; gpu: boolean }): Promise<void>
  unload(): Promise<void>
  generate(req: GenerateRequest, onToken: (t: string) => void): Promise<string>
  cancel(id: string): void
  dispose(): void
}
