# Changelog

All notable changes to this project should be documented in this file.

## Unreleased

- No Speech Model ships with the app any more (ADR-0015). Onboarding asks for one and downloads it; every Installed Speech Model can be removed, and zero installed is a valid state that blocks a Dictation with "No Speech Model installed. Choose one on the Models page." Users upgrading with Large V3 Turbo q5 selected get it downloaded at launch.
- Breaking command-line change: the `model_bundled` error code and the `bundled` field of `models list` are gone, `models remove` removes any Installed Speech Model, and `status` reports `speechModel: null` when none is installed.
- Initial open-source project setup
