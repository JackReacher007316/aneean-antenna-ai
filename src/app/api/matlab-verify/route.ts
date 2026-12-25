// The web service does not impersonate a desktop solver. Validation is done on
// the paired computer and only results returned by that bridge are displayed.
export async function GET() {
  return Response.json(
    {
      ok: false,
      verified: false,
      error:
        "Use Connect solvers in Studio to pair your MATLAB installation. File metadata alone cannot verify a design.",
      kit: "/api/download-kit",
    },
    { status: 409 },
  );
}
export const POST = GET;
