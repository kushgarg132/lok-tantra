import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import NotFound from "../not-found";

it("an unknown address says so and offers a way on", () => {
  const html = renderToStaticMarkup(<NotFound />);
  expect(html).toMatch(/<h1[^>]*>There is no page at this address<\/h1>/);
  expect(html).toContain('href="/"');
});
