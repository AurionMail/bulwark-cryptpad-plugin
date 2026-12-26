declare module "@plugin-host" {
  const host: Record<string, unknown>;
  export default host;
}

declare module "@plugin-host/ui" {
  export const something: unknown;
}