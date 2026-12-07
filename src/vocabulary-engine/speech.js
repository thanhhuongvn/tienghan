// Free browser speech; replace this adapter for a future audio provider.
export function speakKorean(text, rate=1, env=globalThis) {
 const synth=env.speechSynthesis;
 if(!synth || !env.SpeechSynthesisUtterance || !text) return false;
 const voices=synth.getVoices().filter(v=>/^ko(?:[-_]|$)/i.test(v.lang));
 const voice=voices.find(v=>/female|여성|yuna|유나|sunhi|선희|heami|해미/i.test(v.name)) || voices.find(v=>/natural|neural/i.test(v.name)) || voices[0];
 if(!voice) return false;
 const u=new env.SpeechSynthesisUtterance(text);u.lang='ko-KR';u.voice=voice;u.rate=rate;synth.cancel();synth.speak(u);return true;
}
