import test from "node:test";
import assert from "node:assert/strict";
import { parseVoiceCommandRules } from "./parser.ts";
import {
  buildTizenAppLaunchPayload,
  buildTizenInputEndPayload,
  buildTizenTextPayload,
  buildTizenWsKeyPayload,
  expandActionToKeys,
} from "./tv-transport.ts";

test("English volume up with explicit count", () => {
  const res = parseVoiceCommandRules("volume up 4", "en-IN");
  assert.equal(res.ok, true);
  assert.equal(res.source, "rules");
  assert.deepEqual(res.actions[0], {
    type: "key",
    key: "KEY_VOLUP",
    repeat: 4,
    label: "Volume Up ×4",
  });
});

test("Tenglish volume up & down phrases", () => {
  const up = parseVoiceCommandRules("sound penchu 3");
  assert.equal(up.ok, true);
  assert.equal(up.actions[0].type, "key");
  if (up.actions[0].type === "key") {
    assert.equal(up.actions[0].key, "KEY_VOLUP");
    assert.equal(up.actions[0].repeat, 3);
  }

  const down = parseVoiceCommandRules("konchem volume tagginchu");
  assert.equal(down.ok, true);
  if (down.actions[0].type === "key") {
    assert.equal(down.actions[0].key, "KEY_VOLDOWN");
    assert.equal(down.actions[0].repeat, 2);
  }
});

test("Telugu Unicode script commands", () => {
  const volDown = parseVoiceCommandRules("వాల్యూమ్ తగ్గించు", "te-IN");
  assert.equal(volDown.ok, true);
  assert.equal(volDown.actions[0].type, "key");
  if (volDown.actions[0].type === "key") {
    assert.equal(volDown.actions[0].key, "KEY_VOLDOWN");
  }

  const youtube = parseVoiceCommandRules("యూట్యూబ్ ఓపెన్ చేయి", "te-IN");
  assert.equal(youtube.ok, true);
  assert.equal(youtube.actions[0].type, "launch_app");
  if (youtube.actions[0].type === "launch_app") {
    assert.equal(youtube.actions[0].app, "youtube");
  }

  const pause = parseVoiceCommandRules("ఆపు", "te-IN");
  assert.equal(pause.ok, true);
  if (pause.actions[0].type === "key") {
    assert.equal(pause.actions[0].key, "KEY_PAUSE");
  }
});

test("Chained bilingual command", () => {
  const res = parseVoiceCommandRules("mute chesi home vellu");
  assert.equal(res.ok, true);
  assert.equal(res.actions.length, 2);
  assert.equal(res.actions[0].type === "key" && res.actions[0].key, "KEY_MUTE");
  assert.equal(res.actions[1].type === "key" && res.actions[1].key, "KEY_HOME");
});

test("Channel number parsing & key expansion", () => {
  const res = parseVoiceCommandRules("channel 105");
  assert.equal(res.ok, true);
  assert.equal(res.actions[0].type, "channel_number");
  assert.deepEqual(expandActionToKeys(res.actions[0]), [
    "KEY_1",
    "KEY_0",
    "KEY_5",
    "KEY_ENTER",
  ]);
});

test("Power off and wake commands", () => {
  assert.equal(parseVoiceCommandRules("TV off cheyyi").actions[0]?.type, "power_off");
  assert.equal(parseVoiceCommandRules("టీవీ ఆఫ్ చేయి").actions[0]?.type, "power_off");
  assert.equal(parseVoiceCommandRules("turn on tv").actions[0]?.type, "wake");
});

test("Avoids false positive substring matches", () => {
  assert.equal(parseVoiceCommandRules("display support office").ok, false);
});

test("Tizen WebSocket payloads are valid JSON", () => {
  const keyPayload = JSON.parse(buildTizenWsKeyPayload("KEY_VOLUP"));
  assert.equal(keyPayload.method, "ms.remote.control");
  assert.equal(keyPayload.params.DataOfCmd, "KEY_VOLUP");

  const appPayload = JSON.parse(buildTizenAppLaunchPayload("111299001912"));
  assert.equal(appPayload.method, "ms.channel.emit");
  assert.equal(appPayload.params.data.appId, "111299001912");
});

test("Tizen IME live keyboard payloads encode English and Telugu UTF-8", () => {
  const tePayload = JSON.parse(buildTizenTextPayload("తెలుగు పాటలు"));
  assert.equal(tePayload.method, "ms.remote.control");
  assert.equal(tePayload.params.TypeOfRemote, "SendInputString");
  assert.equal(tePayload.params.DataOfCmd, "base64");
  assert.equal(
    Buffer.from(tePayload.params.Cmd, "base64").toString("utf-8"),
    "తెలుగు పాటలు"
  );

  const endPayload = JSON.parse(buildTizenInputEndPayload());
  assert.equal(endPayload.method, "ms.remote.control");
  assert.equal(endPayload.params.TypeOfRemote, "SendInputEnd");
});

test("English play/search inside YouTube, Hotstar, Netflix, and Prime", () => {
  const yt = parseVoiceCommandRules("play attention in youtube", "en-IN");
  assert.equal(yt.ok, true);
  assert.equal(yt.actions[0].type, "play_in_app");
  if (yt.actions[0].type === "play_in_app") {
    assert.equal(yt.actions[0].app, "youtube");
    assert.equal(yt.actions[0].query, "attention");
  }

  const hotstar = parseVoiceCommandRules("play salaar on hotstar", "en-IN");
  assert.equal(hotstar.ok, true);
  assert.equal(hotstar.actions[0].type, "play_in_app");
  if (hotstar.actions[0].type === "play_in_app") {
    assert.equal(hotstar.actions[0].app, "hotstar");
    assert.equal(hotstar.actions[0].query, "salaar");
  }

  const openAndPlay = parseVoiceCommandRules("open youtube and play attention", "en-IN");
  assert.equal(openAndPlay.ok, true);
  assert.equal(openAndPlay.actions.length, 1);
  assert.equal(openAndPlay.actions[0].type, "play_in_app");
  if (openAndPlay.actions[0].type === "play_in_app") {
    assert.equal(openAndPlay.actions[0].app, "youtube");
    assert.equal(openAndPlay.actions[0].query, "attention");
  }

  const searchPrime = parseVoiceCommandRules("search pushpa 2 in prime video", "en-IN");
  assert.equal(searchPrime.ok, true);
  assert.equal(searchPrime.actions[0].type, "play_in_app");
  if (searchPrime.actions[0].type === "play_in_app") {
    assert.equal(searchPrime.actions[0].app, "prime");
    assert.equal(searchPrime.actions[0].query, "pushpa 2");
  }
});

test("Tenglish and Telugu play_in_app parsing", () => {
  const tenglish = parseVoiceCommandRules("youtube lo attention pettu");
  assert.equal(tenglish.ok, true);
  assert.equal(tenglish.actions[0].type, "play_in_app");
  if (tenglish.actions[0].type === "play_in_app") {
    assert.equal(tenglish.actions[0].app, "youtube");
    assert.equal(tenglish.actions[0].query, "attention");
  }

  const tenglishPlay = parseVoiceCommandRules("hotstar lo rrr trailer play cheyyi");
  assert.equal(tenglishPlay.ok, true);
  assert.equal(tenglishPlay.actions[0].type, "play_in_app");
  if (tenglishPlay.actions[0].type === "play_in_app") {
    assert.equal(tenglishPlay.actions[0].app, "hotstar");
    assert.equal(tenglishPlay.actions[0].query, "rrr trailer");
  }

  const teluguYt = parseVoiceCommandRules("యూట్యూబ్‌లో అటెన్షన్ ప్లే చేయి", "te-IN");
  assert.equal(teluguYt.ok, true);
  assert.equal(teluguYt.actions[0].type, "play_in_app");
  if (teluguYt.actions[0].type === "play_in_app") {
    assert.equal(teluguYt.actions[0].app, "youtube");
    assert.equal(teluguYt.actions[0].query, "అటెన్షన్");
  }

  const teluguHotstar = parseVoiceCommandRules("హాట్‌స్టార్‌లో పుష్ప పెట్టు", "te-IN");
  assert.equal(teluguHotstar.ok, true);
  assert.equal(teluguHotstar.actions[0].type, "play_in_app");
  if (teluguHotstar.actions[0].type === "play_in_app") {
    assert.equal(teluguHotstar.actions[0].app, "hotstar");
    assert.equal(teluguHotstar.actions[0].query, "పుష్ప");
  }
});

test("Bare play and app-only launches stay unchanged", () => {
  const playOnly = parseVoiceCommandRules("play", "en-IN");
  assert.equal(playOnly.ok, true);
  assert.equal(playOnly.actions[0].type, "key");
  if (playOnly.actions[0].type === "key") {
    assert.equal(playOnly.actions[0].key, "KEY_PLAY");
  }

  const openYt = parseVoiceCommandRules("open youtube", "en-IN");
  assert.equal(openYt.ok, true);
  assert.equal(openYt.actions[0].type, "launch_app");

  const openYtTe = parseVoiceCommandRules("యూట్యూబ్ ఓపెన్ చేయి", "te-IN");
  assert.equal(openYtTe.ok, true);
  assert.equal(openYtTe.actions[0].type, "launch_app");

  const netflixPettu = parseVoiceCommandRules("Netflix pettu", "en-IN");
  assert.equal(netflixPettu.ok, true);
  assert.equal(netflixPettu.actions[0].type, "launch_app");
});

test("Chained command with app launch still splits properly", () => {
  const chained = parseVoiceCommandRules("mute chesi youtube lo attention pettu");
  assert.equal(chained.ok, true);
  assert.equal(chained.actions.length, 2);
  assert.equal(chained.actions[0].type, "key");
  assert.equal(chained.actions[1].type, "play_in_app");
});

