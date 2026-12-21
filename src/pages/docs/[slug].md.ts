import type { APIRoute, GetStaticPaths } from "astro";
import { getCollection } from "astro:content";
import { SITE_URL } from "../../consts";

export const getStaticPaths: GetStaticPaths = async () => {
  const docs = await getCollection("docs");
  return docs.map((entry) => ({
    params: { slug: entry.id },
    props: { entry },
  }));
};

export const GET: APIRoute = ({ props }) => {
  const entry = props.entry as Awaited<ReturnType<typeof getCollection<"docs">>>[number];
  const canonical = `${SITE_URL}/docs/${entry.id}/`;
  const lines = [
    `# ${entry.data.title}`,
    "",
    entry.data.description ? `> ${entry.data.description}` : "",
    entry.data.description ? "" : "",
    `Source: ${canonical}`,
    "",
    (entry.body ?? "").trim(),
    "",
  ].filter((line, i, arr) => !(line === "" && arr[i - 1] === ""));

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
    },
  });
};
