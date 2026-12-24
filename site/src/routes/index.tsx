import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home-page";
import { site } from "@/lib/site";

export const Route = createFileRoute("/")({
  head: () => ({ links: [{ rel: "canonical", href: `https://${site.domain}/` }] }),
  component: HomePage,
});
