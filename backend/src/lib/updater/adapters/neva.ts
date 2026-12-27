import * as cheerio from "cheerio";
import { httpGet } from "../fetch";
import { cleanName } from "./state-rosters";

// The Houses' sites on the National eVidhan Application (<house>.neva.gov.in, Ministry of Parliamentary Affairs): one
// markup for every State. Stories 10.12 (Council members) and 9.10 (Speakers).

export interface NevaSite { host: string; /** The site's first language when it is not English; the page's own switch then turns it to English. */ culture?: string }

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const TITLES = /^(\((dr|prof)\.?\)|(sri|pu|adv|er|sardar|shri|smt|mr|mrs|dr|prof)\b\.?)\s+/i;

/** "Pu A. B. Example, IPS", "Shri C. Example, IAS (Retd.)" -> the name alone. */
export function bareName(raw: string): string {
  let s = flat(raw).replace(/[\s,(]+(IAS|IPS|IRS|IFS|ACS|TCS)\b.*$/, "");
  while (TITLES.test(s)) s = s.replace(TITLES, "");
  const { name } = cleanName(s);
  // An English name only: a page that stayed in the State's language must not store its script as English.
  if (!name || !/^[A-Za-z][A-Za-z .,'\u2019-]*$/.test(name)) throw new Error("no name in English");
  return name;
}

/** The bare name on a member's card: its picture's `alt`, which mostly leaves the title out, else the printed name. */
const nevaName = (alt: string | undefined, printed: string) => bareName(flat(alt ?? "") || printed);

/** The home page in English, and `path` in the same session. */
export async function nevaGet(site: NevaSite, path?: string): Promise<string> {
  const base = `https://${site.host}`, session = new Map<string, string>();
  let res = await httpGet(`${base}/`, "text/html", false, session);
  if (site.culture) res = await httpGet(`${base}/Home/ChangeInEngCulture?langCulCode=${site.culture}`, "text/html", false, session);
  if (path) res = await httpGet(`${base}${path}`, "text/html", false, session);
  return res.body;
}

export interface Dignitary { title: string; name: string }
/** The cards of the home page ("Hon'ble Speaker" over a name), the member ones only: the Governor's card links elsewhere. */
export function dignitaries(html: string): Dignitary[] {
  const $ = cheerio.load(html);
  return $('a.card[href^="/Member/Details/"]').toArray().flatMap((el) => {
    const title = flat($(el).find(".card-header").text()).replace(/^Hon['\u2019]?ble\s+/i, "");
    return /^(Chief Minister|Speaker|Deputy Speaker)$/i.test(title) ? [{ title: title.toLowerCase(), name: nevaName($(el).find(".card-body img").attr("alt"), $(el).find(".card-footer").text()) }] : [];
  });
}

export interface NevaMember { id: string; name: string; party: string; seat: string }
/** The member directory: the House's number for the member, name, party and how the member was elected. The cards also print birth dates, addresses, phones and emails: never selected. */
export function memberList(html: string): NevaMember[] {
  const $ = cheerio.load(html);
  return $("#tblDataList a.card").toArray().map((el) => {
    const row = $(el).find("tr").toArray().map((tr) => $(tr).find("td")).find((td) => /^Constituency Name/i.test(flat(td.first().text())));
    const id = /^\/Member\/Details\/(\d+)/.exec($(el).attr("href") ?? "")?.[1];
    if (!id) throw new Error("neva: a member's card without a number");
    // "Munger Local Bodies\n-<district>\n(Bihar)": the electorate only.
    return { id, name: nevaName($(el).find(".card-header img").attr("alt"), $(el).find("h3").text()), party: flat($(el).find("h6").text()), seat: row ? flat(row.last().text().trim().split(/\n\s*-/)[0]) : "" };
  });
}
