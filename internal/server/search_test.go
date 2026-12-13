package server

import (
	"encoding/json"
	"html"
	"net/http"
	"net/http/httptest"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"github.com/baelish/alive/api"
)

// The dashboard's search filter reads names, messages and info labels from
// data attributes on each tile, so they must be present and safely escaped.
func TestDashboardTilesCarrySearchData(t *testing.T) {
	originalBoxes := boxStore.GetAll()
	defer func() {
		boxStore.mu.Lock()
		boxStore.boxes = originalBoxes
		boxStore.mu.Unlock()
	}()
	resetBoxStore()
	initTestLogger()
	if err := loadTemplates(); err != nil {
		t.Fatal(err)
	}

	info := map[string]string{"team": "plat'form", "owner": "<b>ops</b>"}
	boxStore.Add(api.Box{
		ID:          "search-box",
		Name:        "Search box",
		DisplayName: "SB",
		Size:        api.Small,
		LastMessage: `it's "down" <again>`,
		Info:        &info,
	})
	boxStore.Add(api.Box{ID: "plain-box", Name: "Plain", Size: api.Small})

	response := httptest.NewRecorder()
	handleRoot(response, httptest.NewRequest(http.MethodGet, "/", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("got status %d, want 200", response.Code)
	}
	body := response.Body.String()

	attr := func(id, name string) (string, bool) {
		tile := regexp.MustCompile(`<div [^>]*id='` + id + `'[^>]*>`).FindString(body)
		if tile == "" {
			t.Fatalf("no tile for %s", id)
		}
		m := regexp.MustCompile(` ` + name + `='([^']*)'`).FindStringSubmatch(tile)
		if m == nil {
			return "", false
		}
		return html.UnescapeString(m[1]), true
	}

	if got, _ := attr("search-box", "data-display-name"); got != "SB" {
		t.Errorf("data-display-name = %q, want SB", got)
	}
	if got, _ := attr("search-box", "data-message"); got != `it's "down" <again>` {
		t.Errorf("data-message = %q", got)
	}
	if got, _ := attr("search-box", "data-info"); got == "" {
		t.Errorf("box with info has no data-info attribute")
	} else {
		var decoded map[string]string
		if err := json.Unmarshal([]byte(got), &decoded); err != nil || !reflect.DeepEqual(decoded, info) {
			t.Errorf("data-info = %q, want the info labels as JSON", got)
		}
	}
	if _, ok := attr("plain-box", "data-info"); ok {
		t.Errorf("box without info has a data-info attribute")
	}
	if _, ok := attr("plain-box", "data-display-name"); ok {
		t.Errorf("box without a display name has a data-display-name attribute")
	}
	if strings.Contains(body, "<b>ops</b>") || strings.Contains(body, "<again>") {
		t.Errorf("dashboard HTML contains unescaped box data")
	}
	for _, want := range []string{"id='filter-search'", "id='shortcuts-help'", "id='shortcuts-open'", "id='display-toggle'", "id='filled-boxes'", "localStorage.getItem('alive.boxStyle')", "id='status-signs'", "localStorage.getItem('alive.statusSigns')"} {
		if !strings.Contains(body, want) {
			t.Errorf("dashboard does not contain %q", want)
		}
	}
}
