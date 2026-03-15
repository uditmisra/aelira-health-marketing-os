import { auth } from "@/lib/auth";
import { createClientRecord, getOrCreateClientRecord, buildClientCookie, CLIENT_COOKIE } from "@/lib/clients";
import { Octokit } from "@octokit/rest";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

const TEMPLATE_OWNER = process.env.GITHUB_REPO_OWNER!;
const TEMPLATE_REPO = process.env.GITHUB_REPO_NAME!;

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!session.accessToken) return NextResponse.json({ error: "GitHub access token not available — re-login" }, { status: 401 });

  const { clientName } = await req.json() as { clientName: string };
  if (!clientName?.trim()) return NextResponse.json({ error: "clientName is required" }, { status: 400 });

  const octokit = new Octokit({ auth: session.accessToken });

  const forkName = clientName.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") + "-marketing-os";

  // Get the authenticated user's login so we can build the correct repo URL.
  // createUsingTemplate doesn't return owner.login reliably in all Octokit versions.
  const { data: viewer } = await octokit.users.getAuthenticated();

  try {
    const { data: repo } = await octokit.repos.createUsingTemplate({
      template_owner: TEMPLATE_OWNER,
      template_repo: TEMPLATE_REPO,
      name: forkName,
      include_all_branches: false,
      private: false,
    });

    const githubRepo = repo.full_name ?? `${viewer.login}/${forkName}`;
    const client = await getOrCreateClientRecord(clientName.trim(), githubRepo);

    const jar = await cookies();
    jar.set(CLIENT_COOKIE, buildClientCookie(client), {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 365,
    });

    return NextResponse.json({ client, githubRepo, forkUrl: repo.html_url }, { status: 201 });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Failed to create workspace repo";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
