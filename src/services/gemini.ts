import { GoogleGenAI } from "@google/genai";

export const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export const LIVE_MODEL = "gemini-2.5-flash-native-audio-preview-09-2025";
export const TEXT_MODEL = "gemini-2.5-flash-lite-latest";
