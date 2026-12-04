#!/usr/bin/env python3
"""Targeted long-connection admission, dedup, and callback reliability tests."""

from __future__ import annotations

import unittest
from unittest.mock import Mock, patch

import feishu_long_connection_client as client


class RecordingExecutor:
    def __init__(self) -> None:
        self.calls: list[tuple[object, tuple[object, ...]]] = []

    def submit(self, function, *args):
        self.calls.append((function, args))
        return Mock()


class LongConnectionReliabilityTests(unittest.TestCase):
    def setUp(self) -> None:
        client.SEEN_EVENTS.clear()
        client.SEEN_LOADED = True

    def event(self, **values: str) -> dict[str, str]:
        event = {
            "open_id": "ou_test",
            "chat_id": "oc_test",
            "message_id": "om_test",
            "message_type": "text",
            "text": "/dd status",
            "event_id": "",
            "event_create_time": "",
            "message_create_time": "",
            "message_update_time": "",
        }
        event.update(values)
        return event

    def test_rejected_and_duplicate_events_start_no_ack_or_progress(self) -> None:
        with patch.object(client, "is_allowed", return_value=(False, "not allowed")), patch.object(client, "update_status"), patch.object(client, "log_line"), patch.object(client.threading, "Thread") as thread:
            client.handle_event(self.event(text="run a long task"))
        thread.assert_not_called()

        with patch.object(client, "is_allowed", return_value=(True, "")), patch.object(client, "remember_event", return_value=False), patch.object(client, "log_line"), patch.object(client.threading, "Thread") as thread:
            client.handle_event(self.event(text="run a long task"))
        thread.assert_not_called()

        with patch.object(client, "is_allowed", return_value=(True, "")), patch.object(client, "remember_event", return_value=True), patch.object(client, "preflight", return_value={"request_id": "pa_test"}), patch.object(client, "deliver_card", return_value={"ok": True}), patch.object(client, "update_status"), patch.object(client, "log_line"), patch.object(client.threading, "Thread") as thread:
            client.handle_event(self.event(text="process C:\\external\\input.txt"))
        thread.assert_not_called()

    def test_only_text_messages_are_admitted_for_routing(self) -> None:
        with patch.object(client, "is_allowed", return_value=(True, "")), patch.object(client, "remember_event") as remember, patch.object(client, "update_status"), patch.object(client, "log_line"):
            admitted = client.admit_event(self.event(message_type="image"))
        self.assertFalse(admitted)
        remember.assert_not_called()

    def test_missing_message_id_uses_event_or_timestamp_and_short_fallback_window(self) -> None:
        event = self.event(message_id="", event_id="evt_1")
        self.assertEqual(client.event_key(event), "event:evt_1")

        timestamped = self.event(message_id="", message_create_time="1720000000000")
        self.assertTrue(client.event_key(timestamped).startswith("timestamp:1720000000000:"))
        self.assertNotEqual(client.event_key(timestamped), client.event_key({**timestamped, "message_create_time": "1720000000001"}))

        fallback = client.event_key(self.event(message_id=""))
        with patch.object(client, "save_seen_events_locked"), patch.object(client.time, "time", return_value=100.0):
            self.assertTrue(client.remember_event(fallback))
        with patch.object(client, "save_seen_events_locked"), patch.object(client.time, "time", return_value=100.0 + client.FALLBACK_SEEN_SECONDS + 1):
            self.assertTrue(client.remember_event(fallback))

    def test_message_submission_reserves_control_executor_for_stop(self) -> None:
        work = RecordingExecutor()
        control = RecordingExecutor()
        with patch.object(client, "extract_event", return_value=self.event(text="/dd 1 stop")), patch.object(client, "admit_event", return_value=True), patch.object(client, "WORK_EXECUTOR", work), patch.object(client, "CONTROL_EXECUTOR", control), patch.object(client.threading, "Thread"):
            client.on_message(Mock())
        self.assertEqual(len(control.calls), 1)
        self.assertEqual(len(work.calls), 0)

    def test_command_callback_returns_without_routing_and_duplicate_submits_once(self) -> None:
        executor = RecordingExecutor()
        action = {
            "open_id": "ou_test",
            "chat_id": "oc_test",
            "message_id": "om_card",
            "callback_id": "evt_callback_1",
            "action_id": "action_1",
            "event_create_time": "1720000000000",
            "value": {"command": "/dd status"},
        }
        with patch.object(client, "extract_card_action", return_value=action), patch.object(client, "is_allowed", return_value=(True, "")), patch.object(client, "WORK_EXECUTOR", executor), patch.object(client, "save_seen_events_locked"), patch.object(client, "log_line"), patch.object(client, "route") as route:
            client.handle_card_action(Mock())
            client.handle_card_action(Mock())
        route.assert_not_called()
        self.assertEqual(len(executor.calls), 1)
        self.assertIs(executor.calls[0][0], client.execute_card_action)

    def test_path_authorization_callback_uses_same_executor(self) -> None:
        executor = RecordingExecutor()
        action = {
            "open_id": "ou_test",
            "chat_id": "oc_test",
            "message_id": "om_card",
            "callback_id": "evt_path_1",
            "action_id": "action_path",
            "event_create_time": "1720000000000",
            "value": {"bridge_action": "allow_read_once", "request_id": "pa_test"},
        }
        with patch.object(client, "extract_card_action", return_value=action), patch.object(client, "is_allowed", return_value=(True, "")), patch.object(client, "WORK_EXECUTOR", executor), patch.object(client, "save_seen_events_locked"), patch.object(client, "log_line"):
            client.handle_card_action(Mock())
        self.assertEqual(len(executor.calls), 1)
        self.assertIs(executor.calls[0][0], client.execute_card_action)

    def test_stop_callback_uses_reserved_control_executor(self) -> None:
        work = RecordingExecutor()
        control = RecordingExecutor()
        action = {
            "open_id": "ou_test",
            "chat_id": "oc_test",
            "message_id": "om_card",
            "callback_id": "evt_stop_1",
            "action_id": "action_stop",
            "event_create_time": "1720000000000",
            "value": {"command": "/dd 1 stop"},
        }
        with patch.object(client, "extract_card_action", return_value=action), patch.object(client, "is_allowed", return_value=(True, "")), patch.object(client, "WORK_EXECUTOR", work), patch.object(client, "CONTROL_EXECUTOR", control), patch.object(client, "save_seen_events_locked"), patch.object(client, "log_line"):
            client.handle_card_action(Mock())
        self.assertEqual(len(control.calls), 1)
        self.assertEqual(len(work.calls), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
