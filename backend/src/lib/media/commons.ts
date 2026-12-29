/** Commons `Special:FilePath/<file>` image URL to its file page (the licence and author live there). */
export function commonsFilePage(url: string): string {
  const m = /commons\.wikimedia\.org\/wiki\/Special:FilePath\/([^?#]+)/.exec(url);
  return m ? `https://commons.wikimedia.org/wiki/File:${m[1]}` : url;
}
