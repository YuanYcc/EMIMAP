// Only for empty address fields. A suggestion never grants a connection.
export function suggestedSite(saved: string): string {
  return saved || "https://agentmapqa.xyz";
}
