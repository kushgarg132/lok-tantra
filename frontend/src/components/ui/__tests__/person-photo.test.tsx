import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { initialsOf, PersonPhoto } from "../PersonPhoto";

const photo = { small: "/api/media/photo/p-128.webp", large: "/api/media/photo/p-400.webp", licence: "CC BY 4.0", author: "A. Person", page: "https://commons.wikimedia.org/wiki/File:A.jpg" };
const html = (p: Partial<Parameters<typeof PersonPhoto>[0]> = {}) => renderToStaticMarkup(<PersonPhoto name="Asha Rao Verma" photo={photo} size="sm" {...p} />);

describe("PersonPhoto", () => {
  it("shows the small copy, sized, lazy and without repeating the name", () => {
    const h = html();
    expect(h).toContain('src="/api/media/photo/p-128.webp"');
    expect(h).toMatch(/<img[^>]*width="40"[^>]*height="40"/);
    expect(h).toContain('loading="lazy"');
    expect(h).toContain('alt=""');
    expect(h).not.toContain("CC BY");
  });
  it("shows the large copy with its author, licence and file page at lg", () => {
    const h = html({ size: "lg" });
    expect(h).toContain('src="/api/media/photo/p-400.webp"');
    expect(h).toContain("A. Person");
    expect(h).toContain('href="https://commons.wikimedia.org/wiki/File:A.jpg"');
  });
  it("shows initials without a photo, on a neutral colour", () => {
    const h = html({ photo: null });
    expect(h).not.toContain("<img");
    expect(h).toContain(">AV<");
    expect(h).not.toContain("style=");
  });
  it("takes initials from first and last name, without titles or brackets", () => {
    expect([initialsOf("Dr. S. Jaishankar"), initialsOf("Modi"), initialsOf("Smt. Nirmala Sitharaman (FM)"), initialsOf("")]).toEqual(["SJ", "M", "NS", ""]);
  });
});
