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
