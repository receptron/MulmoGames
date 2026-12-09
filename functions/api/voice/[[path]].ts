// The voice's model at /api/voice/…: handed on from where it is published (share/voice.ts).
import { voiceFile } from "../../../share/voice.ts";

export const onRequest = (context: { request: Request }): Promise<Response> => voiceFile(context.request);
