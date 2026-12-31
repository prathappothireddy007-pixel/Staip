import { NextRequest, NextResponse } from "next/server";
import { parseVoiceCommandRules } from "@/lib/parser";
import { parseWithGeminiFallback } from "@/lib/gemini-fallback";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      text?: unknown;
      lang?: unknown;
      useAi?: unknown;
    };

    const rawText = typeof body.text === "string" ? body.text.slice(0, 300) : "";
    const lang =
      body.lang === "en-IN" || body.lang === "te-IN" || body.lang === "auto"
        ? body.lang
        : "auto";
    const allowAi = body.useAi !== false;

    const ruleResult = parseVoiceCommandRules(rawText, lang);
    if (ruleResult.ok) {
      return NextResponse.json({
        ...ruleResult,
        aiAvailable: Boolean(process.env.GEMINI_API_KEY),
      });
    }

    if (allowAi && process.env.GEMINI_API_KEY && rawText.trim().length > 0) {
      const geminiResult = await parseWithGeminiFallback(rawText, lang);
      if (geminiResult) {
        return NextResponse.json({
          ...geminiResult,
          aiAvailable: true,
        });
      }
    }

    return NextResponse.json({
      ...ruleResult,
      aiAvailable: Boolean(process.env.GEMINI_API_KEY),
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        rawText: "",
        normalizedText: "",
        source: "none",
        confidence: 0,
        languageHint: "auto",
        explanation: "Invalid request payload.",
        actions: [],
        aiAvailable: Boolean(process.env.GEMINI_API_KEY),
      },
      { status: 400 }
    );
  }
}

export async function GET() {
  return NextResponse.json({
    service: "SmartVoice API",
    tvModel: "UA43T5450AKXXL",
    languages: ["en-IN", "te-IN"],
    aiFallbackConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
}
