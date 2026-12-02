// Tells the browser which demo keys the server holds (never the keys themselves).
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ openai: !!process.env.OPENAI_API_KEY, anthropic: !!process.env.ANTHROPIC_API_KEY });
}
