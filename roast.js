// Vercel serverless function: POST /api/roast
// Holds all prompt-building logic and the Anthropic API key server-side.
// Never expose the key in frontend code.

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Use POST" });
    return;
  }

  const { resumeText, level, section, profile } = req.body || {};

  if (!resumeText || typeof resumeText !== "string" || resumeText.trim().length < 30) {
    res.status(400).json({ error: "resumeText is required and must be at least 30 characters" });
    return;
  }

  const allowedLevels = ["gentle", "medium", "brutal"];
  const roastLevel = allowedLevels.includes(level) ? level : "medium";

  const allowedSections = ["all", "Summary", "Experience", "Education", "Skills", "Projects", "Certifications", "Hobbies"];
  const roastSection = allowedSections.includes(section) ? section : "all";

  const safeProfile = {
    name: (profile && typeof profile.name === "string" && profile.name.trim()) ? profile.name.trim().slice(0, 60) : "this fighter",
    gender: (profile && ["Man", "Woman", "Non-binary", "Prefer not to say"].includes(profile.gender)) ? profile.gender : "Prefer not to say",
    age: (profile && typeof profile.age === "string") ? profile.age : "18-22",
    experience: (profile && typeof profile.experience === "string") ? profile.experience : "0-1 years"
  };

  const levelInstructions = {
    gentle: "Keep the roast light and playful, more teasing than mean. Low intensity.",
    medium: "Make it genuinely funny and a bit savage, but not cruel. Balanced intensity.",
    brutal: "Go hard. Sharp, cutting, no-mercy comedic roasting. Maximum intensity — but still clever, not just insulting."
  };

  const sectionInstructions = roastSection === "all"
    ? `First, identify which of these sections actually appear in the resume with real content (skip any that are missing or empty): Summary/Objective, Experience/Work History, Education, Skills, Projects, Certifications, Hobbies/Interests, Other. Keep them in the order they appear in the resume. Pick at most the 4 most roastable sections.

Within each section, break it down into its individual points — each separate job/role in Experience, each separate degree in Education, each individual skill or skill group in Skills, each project in Projects, each hobby in Hobbies, etc. For each individual point, write one roast line that references that exact point specifically — never a generic joke that could apply to any resume. Include at most 3 of the most roastable points per section, so the whole thing stays tight.`
    : `Focus ONLY on the "${roastSection}" section of the resume. Ignore every other section entirely — do not roast Experience, Skills, Education, etc. unless "${roastSection}" is literally that section.

If this section is missing or empty in the resume, return exactly one section entry with one point whose roast mocks the absence itself (e.g. no Hobbies section, or a suspiciously empty Skills list) — skip straight to the JSON structure below with just that one point.

Otherwise, break the "${roastSection}" section down into its individual points — each separate job/role if it's Experience, each separate degree if it's Education, each individual skill or skill group if it's Skills, each project if it's Projects, each hobby if it's Hobbies, etc. Write one roast line per point, referencing that exact point specifically. Include at most 5 of the most roastable points.`;

  const pronounMap = { "Man": "he/him", "Woman": "she/her", "Non-binary": "they/them", "Prefer not to say": "they/them" };
  const pronouns = pronounMap[safeProfile.gender] || "they/them";

  const personalization = `The contender's name is "${safeProfile.name}". Address them directly by name in the roast lines and verdict, like a ring announcer calling out a boxer. Use these pronouns when referring to them: ${pronouns}. Do NOT make jokes about their gender identity itself — it's only here so you get pronouns right.

They are in the ${safeProfile.age} age bracket and have ${safeProfile.experience} of experience. You CAN use their age bracket and experience level as comedic material where it's genuinely funny relative to what's actually in their resume (e.g. claiming "expert" skills with barely any experience, or a resume that reads like an entry-level grad despite years in the field). Keep this playful, never mean about age itself.`;

  const prompt = `You are a stand-up comedian roasting someone's resume at a comedy roast, in the style of a boxing announcer calling a match. You will be given resume text, some details about the contender, and a roast intensity level.

Roast intensity: ${roastLevel.toUpperCase()}. ${levelInstructions[roastLevel]}

${personalization}

Resume text:
"""
${resumeText.slice(0, 6000)}
"""

${sectionInstructions}

Respond with ONLY valid JSON, no markdown formatting, no code fences, no preamble. Use this exact structure:
{
  "score": <integer 1-10, how "roastable" this is, 10 = maximum chaos>,
  "sections": [
    {
      "section": "<short section name, e.g. Experience, Skills, Hobbies>",
      "points": [
        { "label": "<very short tag for this specific point, e.g. a job title or skill name>", "roast": "<the roast line for this exact point, addressing them by name>" }
      ]
    }
  ],
  "verdict": "<one punchy closing line in boxing-announcer style, using their name>",
  "tips": ["<one genuinely useful, specific piece of resume advice>", "<a second genuinely useful, specific piece of resume advice>"]
}

The tips must be real, actionable, specific advice a career coach would give, based on what's actually in this resume${roastSection === "all" ? "" : `, focused on the "${roastSection}" section`}.`;

  const GATEWAY_URL = "https://gateway-buildathon.ltl.sh/v1/chat/completions";

  try {
    const gatewayRes = await fetch(GATEWAY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.BIFROST_API_KEY}`
      },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.9,
        max_tokens: 1500
      })
    });

    if (!gatewayRes.ok) {
      const errText = await gatewayRes.text();
      console.error("Gateway API error:", gatewayRes.status, errText);
      res.status(502).json({ error: "The roast engine is down. Try again in a moment." });
      return;
    }

    const data = await gatewayRes.json();
    const messageContent = data?.choices?.[0]?.message?.content;

    if (!messageContent) {
      res.status(502).json({ error: "No response from the roast engine." });
      return;
    }

    let clean = messageContent.trim();
    clean = clean.replace(/^```json\s*/i, "").replace(/^```\s*/, "").replace(/```\s*$/, "");

    let roast;
    try {
      roast = JSON.parse(clean);
    } catch (parseErr) {
      console.error("Failed to parse model output:", clean);
      res.status(502).json({ error: "The roast came back malformed. Try again." });
      return;
    }

    res.status(200).json(roast);
  } catch (err) {
    console.error("Server error:", err);
    res.status(500).json({ error: "Something went wrong on our end." });
  }
}
