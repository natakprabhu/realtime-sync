import axios from "axios";
import * as cheerio from "cheerio";
import qs from "qs";

const DEVICES = [
  "RSS20240477559",
  "RSS202501106005",
  "Rss202510129441"
];

/**
 * Build a multipart/form-data body matching the exact browser request payload.
 * Each call sends one device in lstBoxTest for per-device result tracking.
 */
async function uploadToDevice(hardwareUrl, cookieHeader, viewState, viewStateGen, previousPage, card, device) {
  const form = new FormData();

  // ASP.NET hidden fields
  form.append("__EVENTTARGET", "");
  form.append("__EVENTARGUMENT", "");
  form.append("__LASTFOCUS", "");
  form.append("__VIEWSTATE", viewState);
  form.append("__VIEWSTATEGENERATOR", viewStateGen);
  form.append("__VIEWSTATEENCRYPTED", "");
  form.append("__PREVIOUSPAGE", previousPage || "");

  // Header / global form fields
  form.append("ctl00$txtemailid", "");
  form.append("ctl00$txtphoneno", "");
  form.append("ctl00$txtPhoneOtp", "");
  form.append("ctl00$txtemailOTP", "");

  // Main content fields (must match exactly what the browser sends)
  form.append("ctl00$MainContent$Device_List", device);
  form.append("ctl00$MainContent$searchtext", "");
  form.append("ctl00$MainContent$CboEmp_selection", "Active Employee");
  form.append("ctl00$MainContent$UserPriv", "User");
  form.append("ctl00$MainContent$UserID", "");
  form.append("ctl00$MainContent$UserName", "");
  form.append("ctl00$MainContent$Password", "");
  form.append("ctl00$MainContent$CardNum", card);
  form.append("ctl00$MainContent$QRCode", "");
  form.append("ctl00$MainContent$DropDownList2", "User");
  form.append("ctl00$MainContent$TextBox4", "");
  form.append("ctl00$MainContent$TextBox5", "");
  form.append("ctl00$MainContent$TextBox6", "");
  form.append("ctl00$MainContent$TextBox7", "");

  // Grid checkbox — required by ASP.NET state
  form.append("ctl00$MainContent$Grid1$ctl02$cbRows", "on");

  // Target device (single per request for per-device result tracking)
  form.append("ctl00$MainContent$lstBoxTest", device);

  // Remaining fields
  form.append("ctl00$MainContent$DropDownList3", "User");
  form.append("ctl00$MainContent$txtremoteENrollnumber", "");
  form.append("ctl00$MainContent$txtremoteName", "");
  form.append("ctl00$MainContent$cbo_remote_backupnumber", "0");

  // Empty file upload (browser sends an empty file field)
  form.append("ctl00$MainContent$FileUpload1", new Blob([]), "");

  // Fingerprint checkbox — CRITICAL: was missing from previous implementation
  form.append("ctl00$MainContent$Fp", "on");

  // Submit button — note the trailing space, must match exactly
  form.append("ctl00$MainContent$Button10", "Upload User In Multiple Device ");

  // Footer search field
  form.append("ctl00$txtsearch", "");

  const response = await fetch(hardwareUrl, {
    method: "POST",
    headers: {
      Cookie: cookieHeader,
      Origin: "https://onlinerealsoft.com",
      Referer: hardwareUrl,
      "Upgrade-Insecure-Requests": "1",
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36"
    },
    body: form,
    signal: AbortSignal.timeout(60000) // 60s timeout — server takes ~10s per device
  });

  return response;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  const { card } = req.body;
  if (!card) {
    return res.status(400).json({ message: "Card number is required" });
  }

  try {
    console.log(`\n=== Starting sync for card: ${card} ===`);

    const baseUrl = "https://onlinerealsoft.com";
    const loginUrl = `${baseUrl}/Default.aspx`;
    const hardwareUrl = `${baseUrl}/S_Hardware.aspx`;

    // ─── 1. Get login page VIEWSTATE ─────────────────────────────────────────
    const initialPage = await axios.get(loginUrl, { timeout: 15000 });
    const $login = cheerio.load(initialPage.data);
    const loginCookies = initialPage.headers["set-cookie"] || [];

    const loginPayload = qs.stringify({
      "__VIEWSTATE": $login("#__VIEWSTATE").val(),
      "__VIEWSTATEGENERATOR": $login("#__VIEWSTATEGENERATOR").val(),
      "TextBox1": process.env.REALSOFT_USER,
      "TextBox2": process.env.REALSOFT_COMPANY,
      "TextBox3": process.env.REALSOFT_PASS,
      "Button1": "Log in"
    });

    // ─── 2. Login ─────────────────────────────────────────────────────────────
    console.log("Logging in...");
    const loginResponse = await axios.post(loginUrl, loginPayload, {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: loginCookies.join("; ")
      },
      maxRedirects: 5,
      validateStatus: (s) => s >= 200 && s < 400,
      timeout: 15000
    });

    const sessionCookies = [
      ...loginCookies,
      ...(loginResponse.headers["set-cookie"] || [])
    ];
    const cookieHeader = sessionCookies.join("; ");

    // ─── 3. Confirm login worked ──────────────────────────────────────────────
    const checkPage = await axios.get(hardwareUrl, {
      headers: { Cookie: cookieHeader },
      timeout: 15000
    });
    if (cheerio.load(checkPage.data)("title").text().toLowerCase().includes("login")) {
      throw new Error("Login failed – check credentials in .env.local");
    }
    console.log("Login confirmed ✓");

    // ─── 4. Per-device upload (fresh VIEWSTATE each time) ────────────────────
    const results = [];

    for (const device of DEVICES) {
      console.log(`  → Uploading to: ${device}`);

      try {
        // Fetch a fresh hardware page to get a valid VIEWSTATE for this POST
        // (ASP.NET invalidates VIEWSTATE after use)
        const hwPage = await axios.get(hardwareUrl, {
          headers: { Cookie: cookieHeader },
          timeout: 15000
        });
        const $hw = cheerio.load(hwPage.data);

        const viewState    = $hw("#__VIEWSTATE").val() || "";
        const viewStateGen = $hw("#__VIEWSTATEGENERATOR").val() || "";
        const previousPage = $hw("#__PREVIOUSPAGE").val() || "";

        const uploadRes = await uploadToDevice(
          hardwareUrl, cookieHeader,
          viewState, viewStateGen, previousPage,
          card, device
        );

        const responseText = await uploadRes.text();
        const $result = cheerio.load(responseText);

        // Parse result label from ASP.NET page
        const labelText = (
          $result("#ctl00_MainContent_lblMsg").text() ||
          $result("#lblMsg").text() ||
          $result(".msg").text() ||
          ""
        ).trim();

        const isFailed = labelText.toLowerCase().includes("error") ||
                         labelText.toLowerCase().includes("fail") ||
                         labelText.toLowerCase().includes("invalid") ||
                         !uploadRes.ok;

        const status  = isFailed ? "failed" : "success";
        const message = labelText || (uploadRes.ok ? "Pushed successfully" : `HTTP ${uploadRes.status}`);

        console.log(`     ${status === "success" ? "✓" : "✕"} ${device}: ${message}`);
        results.push({ device, status, message });

      } catch (devErr) {
        console.error(`     ✕ ${device}: ${devErr.message}`);
        results.push({ device, status: "failed", message: devErr.message });
      }
    }

    const successCount = results.filter(r => r.status === "success").length;
    console.log(`\n=== Done: ${successCount}/${results.length} ===`);

    return res.status(200).json({
      message: `Sync complete — ${successCount}/${results.length} devices updated`,
      results
    });

  } catch (err) {
    console.error("Fatal error:", err.message);
    return res.status(500).json({ message: "Sync failed", error: err.message });
  }
}
