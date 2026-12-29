import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { RepresentativeDiscovery } from "../RepresentativeDiscovery";

it("offers PIN code, constituency and State search, and no location search", () => {
  const html = renderToStaticMarkup(<RepresentativeDiscovery initialRepresentatives={[]} states={["Kerala"]} />);
  for (const label of ["By PIN Code", "By Constituency", "By State"]) expect(html).toContain(label);
  expect(html).not.toContain("GPS");
});
