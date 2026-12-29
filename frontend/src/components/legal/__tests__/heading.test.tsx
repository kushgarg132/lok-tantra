import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { title } from "@/components/ui/page";
import { LegalPage } from "../LegalPage";

it("the page heading has the size of a page heading", () => {
  const html = renderToStaticMarkup(<LegalPage title="legal.updated" lead="legal.draft" sections={[]} />);
  expect(html).toContain(`<h1 class="${title}"`);
});
