package server

import (
	"strings"
	"testing"

	"github.com/baelish/alive/api"
)

func TestBoxInfoLiveStatus(t *testing.T) {
	if err := loadTemplates(); err != nil {
		t.Fatal(err)
	}

	for _, status := range []api.Status{api.Red, api.Green, api.Amber, api.Grey, api.NoUpdate} {
		var page strings.Builder
		if err := templates.ExecuteTemplate(&page, TemplateBoxInfo, api.Box{Status: status}); err != nil {
			t.Fatal(err)
		}
		// Live updates target this cell, using the same status as the box colour.
		want := `<th>Status:</th><td class="info-status">` + status.String() + `</td>`
		if !strings.Contains(page.String(), want) {
			t.Errorf("box info missing live status cell %q", want)
		}
	}
}
