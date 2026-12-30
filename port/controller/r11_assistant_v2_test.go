package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestR11AssistantPreviewEmbedded(t *testing.T) {
	rec := httptest.NewRecorder()
	(&controller{}).serveFullR11UI(rec, httptest.NewRequest(http.MethodGet, "/r11", nil))
	page := rec.Body.Bytes()
	if rec.Code != http.StatusOK || bytes.Contains(page, []byte("/*R11_ASSISTANT_V2*/")) {
		t.Fatal("R11 failed to inject the assistant")
	}
	for _, code := range []string{`id="openAg22"`, "window.openAg22=openPreview", `onclick="makeAssistantProposal()"`} {
		if bytes.Count(page, []byte(code)) != 1 {
			t.Errorf("expected a single occurrence of %q", code)
		}
	}
}
