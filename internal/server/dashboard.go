package server

import (
	"context"
	"encoding/json"
	"fmt"
	"html/template"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"go.uber.org/zap"
)

// Template names
const (
	TemplateDashboard = "dashboard"
	TemplateInfoPage  = "infoPage"
	TemplateHead      = "head"
	TemplateStatusBar = "statusBar"
	TemplateBoxGrid   = "boxGrid"
	TemplateBox       = "box"
	TemplateDrawerInfo = "drawerInfo"
	TemplateBoxInfo   = "boxInfo"
)

const dashboard = `
{{ define "dashboard" }}
<!DOCTYPE html>
{{ template "head" . }}
<html>
	<body onresize='rightSizeBigBox("dashboard");' onload='rightSizeBigBox("dashboard"); keepalive(); initDashboard();'>
		<input type="hidden" id="refreshed" value="no">
		<div id='big-box' class='big-box'>
			{{ template "statusBar" true }}
			<div class="dashboard-viewport">
				<div id="boxes-grid" class="boxes-grid">{{ template "boxGrid" . }}</div>
				<div id="drawer-backdrop" class="drawer-backdrop" onclick="closeDrawer()"></div>
				<aside id="side-drawer-panel" class="side-drawer-panel" aria-hidden="true">
					<div id="drawer-resize-handle" class="drawer-resize-handle" title="Resize details panel"></div>
					<div id="drawer-content"></div>
				</aside>
			</div>
		</div>
	</body>
</html>
{{ end }}`

const infoPage = `
{{ define "infoPage" }}
<!DOCTYPE html>
{{ template "head" . }}
<html>
	<body onresize='rightSizeBigBox();' onload='rightSizeBigBox(); keepalive();'>
	<input type="hidden" id="refreshed" value="no">
		<div id='big-box' class='big-box'>
		    {{ template "statusBar" false }}
		    {{ template "boxInfo" . }}
		</div>
	</body>
</html>
{{ end }}`

const generic = `
{{ define "head" }}
<head>
  <script>
    /* Apply display settings before the first paint: ?boxes=, ?theme= and ?signs=
       win, then the choices saved in this browser (see the display menu).
       With no theme chosen the browser's preference decides (light if none). */
    try {
      var params = new URLSearchParams(location.search);
      var boxes = params.get('boxes');
      if (boxes !== 'filled' && boxes !== 'plain') boxes = localStorage.getItem('alive.boxStyle');
      if (boxes === 'filled') document.documentElement.classList.add('filled-boxes');
      var theme = params.get('theme');
      if (theme !== 'auto' && theme !== 'light' && theme !== 'dark') theme = localStorage.getItem('alive.theme');
      if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme);
      var signs = params.get('signs');
      if (signs !== 'on' && signs !== 'off') signs = localStorage.getItem('alive.statusSigns');
      if (signs !== 'off') document.documentElement.classList.add('status-signs');
    } catch (e) {}
  </script>
  <link rel='stylesheet' type='text/css' href='/static/standard.css'/>
	<link rel='icon' type='image/svg+xml' href='/static/favicon.svg'/>
  <script src='/static/scripts.js'></script>
</head>
{{ end }}

{{ define "statusBar" }}
<div id='status-bar' class='status fullwidth box'>
  <p class='title'>Status</p>
  <span class='status-center'><button class='message' type='button' aria-label='Live status. Double-click or press Enter to change the background color.'></button><p class='tooltip' id='tooltip' display="none"></p></span>
	<div class='status-tools'>
		<p class='lastUpdated'></p>
		{{ if . }}<div class='status-menus'>
		<div id='display-menu' class='filter-menu'>
			<button type='button' id='display-toggle' class='filter-toggle' aria-haspopup='true' aria-expanded='false' aria-controls='display-popover' aria-label='Display settings' title='Display settings (s)' aria-keyshortcuts='s'><svg viewBox='0 0 24 24' aria-hidden='true'><circle cx='12' cy='12' r='3'></circle><path d='M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'></path></svg></button>
			<div id='display-popover' class='filter-popover' role='group' aria-label='Display settings' tabindex='-1' hidden>
				<p class='filter-heading'>Display</p>
				<div class='setting-row'><span class='setting-label'><span id='theme-label'>Theme</span> <kbd aria-hidden='true'>t</kbd></span><div class='filter-chips' role='group' aria-labelledby='theme-label'>
					<button type='button' class='filter-chip theme-choice' data-theme-choice='auto' aria-pressed='true' title='Follow the browser (light if it has no preference)'>Auto</button>
					<button type='button' class='filter-chip theme-choice' data-theme-choice='light' aria-pressed='false'>Light</button>
					<button type='button' class='filter-chip theme-choice' data-theme-choice='dark' aria-pressed='false'>Dark</button>
				</div></div>
				<label class='setting-switch' title='Fill each box with its status colour'><span class='setting-label'>Coloured boxes <kbd aria-hidden='true'>c</kbd></span><input type='checkbox' role='switch' id='filled-boxes' aria-keyshortcuts='c'></label>
				<label class='setting-switch' title='Mark amber, red and grey boxes with a shape and symbol, so status does not rely on colour alone'><span class='setting-label'>Status signs <kbd aria-hidden='true'>i</kbd></span><input type='checkbox' role='switch' id='status-signs' aria-keyshortcuts='i'></label>
				<p class='filter-hint'>Keys work while this menu is open. Settings are saved in this browser only.</p>
			</div>
		</div>
		<div id='filter-menu' class='filter-menu'>
			<button type='button' id='filter-toggle' class='filter-toggle' aria-haspopup='true' aria-expanded='false' aria-controls='filter-popover' aria-label='Filter boxes' title='Filter boxes (/)' aria-keyshortcuts='/'><svg viewBox='0 0 24 24' aria-hidden='true'><line x1='21' y1='4' x2='14' y2='4'></line><line x1='10' y1='4' x2='3' y2='4'></line><line x1='21' y1='12' x2='12' y2='12'></line><line x1='8' y1='12' x2='3' y2='12'></line><line x1='21' y1='20' x2='16' y2='20'></line><line x1='12' y1='20' x2='3' y2='20'></line><line x1='14' y1='2' x2='14' y2='6'></line><line x1='8' y1='10' x2='8' y2='14'></line><line x1='16' y1='18' x2='16' y2='22'></line></svg><span class='filter-active-dot' aria-hidden='true'></span></button>
			<div id='filter-popover' class='filter-popover' role='group' aria-label='Filter boxes' hidden>
				<label class='filter-heading' for='filter-search'>Search</label>
				<input type='search' id='filter-search' class='filter-search' placeholder='Name or team:platform' autocomplete='off' spellcheck='false' aria-describedby='filter-search-hint'>
				<p id='filter-search-hint' class='filter-hint filter-search-hint'>Words match box names. Use <code>name:</code>, <code>id:</code>, <code>message:</code> or an info label such as <code>team:</code> to be specific. Quote "two words".</p>
				<p class='filter-heading'>Status</p>
				<div class='filter-chips'>
					<button type='button' class='filter-chip' data-status='all' aria-pressed='true' aria-keyshortcuts='l' title='Show all statuses (l)'>All</button>
					<button type='button' class='filter-chip' data-status='green' aria-pressed='false' aria-keyshortcuts='g' title='Show green boxes (g)'><span class='filter-dot' aria-hidden='true'></span>Green<span class='filter-count'></span></button>
					<button type='button' class='filter-chip' data-status='grey' aria-pressed='false' aria-keyshortcuts='e' title='Show grey boxes (e)'><span class='filter-dot' aria-hidden='true'></span>Grey<span class='filter-count'></span></button>
					<button type='button' class='filter-chip' data-status='amber' aria-pressed='false' aria-keyshortcuts='a' title='Show amber boxes (a)'><span class='filter-dot' aria-hidden='true'></span>Amber<span class='filter-count'></span></button>
					<button type='button' class='filter-chip' data-status='red' aria-pressed='false' aria-keyshortcuts='r' title='Show red boxes, including no update (r)'><span class='filter-dot' aria-hidden='true'></span>Red<span class='filter-count'></span></button>
				</div>
				<p class='filter-hint'>Click to show one status. Ctrl or Shift-click to combine.</p>
				<button type='button' id='shortcuts-open' class='shortcuts-open' aria-keyshortcuts='?'>Keyboard shortcuts <kbd>?</kbd></button>
			</div>
		</div>
		</div>
		<dialog id='shortcuts-help' class='shortcuts-help' aria-labelledby='shortcuts-title'>
			<div class='shortcuts-panel'>
				<div class='shortcuts-header'>
					<h2 id='shortcuts-title'>Keyboard shortcuts</h2>
					<button type='button' class='shortcuts-close' aria-label='Close keyboard shortcuts'><svg viewBox='0 0 24 24' aria-hidden='true'><line x1='18' y1='6' x2='6' y2='18'></line><line x1='6' y1='6' x2='18' y2='18'></line></svg></button>
				</div>
				<h3>Filtering</h3>
				<dl class='shortcuts-list'>
					<div><dt><kbd>/</kbd></dt><dd>Search boxes</dd></div>
					<div><dt><kbd>g</kbd> <kbd>e</kbd> <kbd>a</kbd> <kbd>r</kbd></dt><dd>Show only green, grey, amber or red boxes</dd></div>
					<div><dt><kbd>Shift</kbd> + <kbd>g</kbd> <kbd>e</kbd> <kbd>a</kbd> <kbd>r</kbd></dt><dd>Add or remove a status</dd></div>
					<div><dt><kbd>l</kbd></dt><dd>Show all statuses</dd></div>
					<div><dt><kbd>c</kbd></dt><dd>Clear all filters (statuses and search)</dd></div>
				</dl>
				<h3>In the search box</h3>
				<dl class='shortcuts-list'>
					<div><dt><kbd>Enter</kbd></dt><dd>Close the filter menu</dd></div>
					<div><dt><kbd>Esc</kbd></dt><dd>Clear the search, then close the menu</dd></div>
				</dl>
				<h3>Display</h3>
				<dl class='shortcuts-list'>
					<div><dt><kbd>s</kbd></dt><dd>Open or close display settings</dd></div>
					<div><dt><kbd>s</kbd> then <kbd>t</kbd></dt><dd>Change theme (auto, light, dark)</dd></div>
					<div><dt><kbd>s</kbd> then <kbd>c</kbd></dt><dd>Switch coloured boxes on or off</dd></div>
					<div><dt><kbd>s</kbd> then <kbd>i</kbd></dt><dd>Switch status signs on or off</dd></div>
				</dl>
				<h3>General</h3>
				<dl class='shortcuts-list'>
					<div><dt><kbd>Esc</kbd></dt><dd>Close a menu or the box details</dd></div>
					<div><dt><kbd>?</kbd></dt><dd>Show or hide this help</dd></div>
				</dl>
			</div>
		</dialog>{{ end }}
	</div>
</div>
{{ end }}`

const boxGrid = `
{{ define "boxGrid" }}
  {{ range . }}
    {{ template "box" . }}
  {{ end }}
{{ end }}

{{ define "box" }}
<div onclick='boxClick(this.id)' onmouseover='boxHover(this.dataset.sortName)' onmouseout='boxOut()' id='{{ .ID }}' data-sort-name='{{ .Name }}'{{ with .DisplayName }} data-display-name='{{ . }}'{{ end }} data-message='{{ .LastMessage }}'{{ with .Info }} data-info='{{ InfoJSON . }}'{{ end }} class='{{ .Status }} {{ .Size }} box'>
    <p class='title'>{{ if .DisplayName }}{{ .DisplayName }}{{ else }}{{ .Name }}{{ end }}</p>
	<div class='stat'><span class='stat-value'>{{ .Stat }}</span></div>
    <p class='maxTBU'>{{ .MaxTBU }}</p>
    <p class='expireAfter'>{{ .ExpireAfter }}</p>
</div>
{{ end }}`

const drawerInfo = `
{{ define "drawerInfo" }}
<div class="drawer-header-wrapper {{ .Status }}">
	<div class="drawer-header">
		<h2 class="drawer-title">{{ if .DisplayName }}{{ .DisplayName }}{{ else }}{{ .Name }}{{ end }}</h2>
		<div class="drawer-actions"><a class="drawer-open-page" href="/box/{{ .ID }}" target="_blank" rel="noopener noreferrer" aria-label="Open full box page" title="Open full box page"><svg class="drawer-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3h7v7"></path><path d="M10 14 21 3"></path><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"></path></svg></a><button class="drawer-close" type="button" aria-label="Close details" onclick="closeDrawer()"><svg class="drawer-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></svg></button></div>
	</div>
</div>
<div class="drawer-tabs">
	<button class="drawer-tab active" onclick="switchDrawerTab(event, 'overview')">Overview</button>
	<button class="drawer-tab" onclick="switchDrawerTab(event, 'events')">Events</button>
</div>
<div class="drawer-content-area">
	<div id="drawer-tab-overview" class="drawer-tab-content active">
		<div class="drawer-section drawer-status-details">
			<h3>Status Details</h3>
			{{ if .Description }}<p class="drawer-description">{{ .Description }}</p>{{ end }}
			<dl class="drawer-meta">
				<dt>Name</dt><dd><span class="drawer-metadata-value drawer-name">{{ .Name }}</span></dd>
				<dt>ID</dt><dd><span class="drawer-metadata-value">{{ .ID }}</span></dd>
				<dt>Size</dt><dd><span class="drawer-metadata-value">{{ .Size }}</span></dd>
				{{ if .Stat }}<dt class="drawer-stat-label">Stat</dt><dd class="drawer-stat"><span class="drawer-metadata-value">{{ .Stat }}</span></dd>{{ end }}
				{{ if .MaxTBU }}<dt class="drawer-max-tbu-label">Max TBU</dt><dd class="drawer-max-tbu"><svg class="metadata-icon" viewBox="0 0 24 24" aria-label="Max TBU"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg><span class="drawer-metadata-value">{{ .MaxTBU }}</span></dd>{{ end }}
				{{ if .ExpireAfter }}<dt class="drawer-expire-after-label">Expires after</dt><dd class="drawer-expire-after"><svg class="metadata-icon" viewBox="0 0 24 24" aria-label="Expires after"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg><span class="drawer-metadata-value">{{ .ExpireAfter }}</span></dd>{{ end }}
			</dl>
		</div>
		{{ if .Info }}<div class="drawer-section drawer-metadata"><h3>Metadata</h3><dl class="drawer-meta">{{ range $key, $value := .Info }}<dt>{{ $key }}</dt><dd><span class="drawer-metadata-value">{{ $value }}</span></dd>{{ end }}</dl></div>{{ end }}
		{{ if .Links }}<div class="drawer-section drawer-links"><h3>Links</h3>{{ range .Links }}<a href="{{ .URL }}" target="_blank" rel="noopener noreferrer"><svg class="external-link-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3h7v7"></path><path d="M10 14 21 3"></path><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"></path></svg><span>{{ .Name }}</span></a><br />{{ end }}</div>{{ end }}
		<div class="drawer-section drawer-latest-update"><h3>Latest update</h3><div class="event-log-card {{ .Status | EventStatus }}"><div class="event-top"><strong class="event-status">{{ .Status | EventStatus }}</strong><div class="event-leading">{{ if .Messages }}{{ with index .Messages 0 }}{{ if .MaxTBU }}<span class="event-indicator" aria-label="Max TBU: {{ .MaxTBU }}" title="Max TBU: {{ .MaxTBU }}"><svg class="event-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg><span>{{ .MaxTBU }}</span></span>{{ end }}{{ if .ExpireAfter }}<span class="event-indicator" aria-label="Expires after: {{ .ExpireAfter }}" title="Expires after: {{ .ExpireAfter }}"><svg class="event-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg><span>{{ .ExpireAfter }}</span></span>{{ end }}{{ end }}{{ end }}</div></div><div class="event-message">{{ $.LastMessage }}</div><small>{{ $.LastUpdate.Format "2006-01-02T15:04:05.000Z07:00" }}</small></div></div>
	</div>
	<div id="drawer-tab-events" class="drawer-tab-content">
		<div class="drawer-section drawer-events"><h3>Event log</h3><div class="event-log">{{ range .Messages }}<div class="event-log-card {{ .Status | EventStatus }}"><div class="event-top"><strong class="event-status">{{ .Status | EventStatus }}</strong><div class="event-leading">{{ if .MaxTBU }}<span class="event-indicator" aria-label="Max TBU: {{ .MaxTBU }}" title="Max TBU: {{ .MaxTBU }}"><svg class="event-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg><span>{{ .MaxTBU }}</span></span>{{ end }}{{ if .ExpireAfter }}<span class="event-indicator" aria-label="Expires after: {{ .ExpireAfter }}" title="Expires after: {{ .ExpireAfter }}"><svg class="event-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg><span>{{ .ExpireAfter }}</span></span>{{ end }}</div></div><div class="event-message">{{ .Message }}</div><small>{{ .TimeStamp.Format "2006-01-02T15:04:05.000Z07:00" }}</small></div>{{ end }}</div></div>
	</div>
</div>
{{ end }}`

const boxInfo = `
{{ define "boxInfo" }}
<div id="{{ .ID }}" class="{{ .Status }} fullwidth info box">
  <h2>{{ .Name }}</h2>
  {{ if .Links }}{{ range .Links }}<a href="{{ .URL }}" target="_blank" rel="noopener noreferrer">{{ .Name }}</a><br />{{ end }}{{ end }}

  <table>
  {{ if .DisplayName }}<tr><th>Display name:</th><td>{{ .DisplayName }}</td></tr>{{ end }}
  {{ if .Description }}<tr><th>Description:</th><td>{{ .Description }}</td></tr>{{ end }}
  <tr><th>ID:</th><td>{{ .ID }}</td></tr>
  <tr><th>Status:</th><td class="info-status">{{ .Status }}</td></tr>
  <tr><th>Size:</th><td>{{ .Size }}</td></tr>
  <tr class="info-stat" {{ if not .Stat }}style="display: none;"{{ end }}><th>Stat:</th><td class="info-stat-value">{{ .Stat }}</td></tr>
  {{ if .Info }}<tr><th>Info:</th><td><table>{{ range $key, $value := .Info }}<tr><th>{{ $key }}:</th><td>{{ $value }}</td></tr>{{ end }}</table></td></tr>{{ end }}
  <tr><th>Last message:</th><td class="message">{{ .LastMessage }}</td></tr>
  <tr><th>Last updated:</th><td class="lastUpdated">{{ .LastUpdate.Format "2006-01-02T15:04:05.000Z07:00" }}</td></tr>
  <tr class="maxTBU" {{ if not .MaxTBU }}style="display: none;"{{ end }}><th>Max TBU:</th><td>{{ .MaxTBU }}</td></tr>
  <tr class="expireAfter" {{ if not .ExpireAfter }}style="display: none;"{{ end }}><th>Expires after:</th><td>{{ .ExpireAfter }}</td></tr>
  <tr><th>Previous Messages:</th><td><ul class="previousMessages">{{ range $m := .Messages }}<li>{{ $m.TimeStamp.Format "2006-01-02T15:04:05.000Z07:00" }}: {{ $m.Status | ToUpper }} ({{ $m.Message }})</li>{{ end }}</ul></td></tr>

</div>
{{ end }}`

var templates *template.Template

// templateFuncMap returns the template functions available to templates
func templateFuncMap() template.FuncMap {
	return template.FuncMap{
		"EventStatus": eventStatusFunc,
		"ToUpper":     strings.ToUpper,
		"InfoJSON":    infoJSONFunc,
	}
}

// infoJSONFunc encodes a box's info labels for the dashboard's search filter.
func infoJSONFunc(info *map[string]string) (string, error) {
	if info == nil {
		return "", nil
	}
	b, err := json.Marshal(*info)
	return string(b), err
}

// eventStatusFunc converts status to display string
func eventStatusFunc(status interface{}) string {
	statusStr := fmt.Sprintf("%v", status)
	if statusStr == "noUpdate" {
		return "red"
	}
	if statusStr == "" {
		return "grey"
	}
	return statusStr
}

func loadTemplates() error {
	// Start with base template and func map
	root := template.New("root").Funcs(templateFuncMap())

	// Parse all template strings into a single tree
	var err error
	templates, err = root.Parse(generic + boxGrid + drawerInfo + boxInfo + dashboard + infoPage)
	if err != nil {
		return fmt.Errorf("failed to parse templates: %w", err)
	}
	return nil
}

func handleRoot(w http.ResponseWriter, r *http.Request) {
	// Get all boxes from store (thread-safe)
	boxes := boxStore.GetAll()

	err := templates.ExecuteTemplate(w, TemplateDashboard, boxes)
	if err != nil {
		logger.Error("failed to execute dashboard template", zap.Error(err))
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
}

func handleStatus(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, err := fmt.Fprint(w, `{"status":"ok"}`)
	if err != nil {
		logger.Error("failed to write status response", zap.Error(err))
	}
}

func handleBox(w http.ResponseWriter, r *http.Request) {
	id := boxIDParam(r)
	if id == "" {
		http.Error(w, "Box ID is required", http.StatusBadRequest)
		return
	}

	// Get box from store (thread-safe)
	box, err := boxStore.GetByID(id)
	if err != nil {
		logger.Error("failed to get box", zap.String("id", id), zap.Error(err))
		http.Error(w, "Box not found", http.StatusNotFound)
		return
	}

	err = templates.ExecuteTemplate(w, TemplateInfoPage, box)
	if err != nil {
		logger.Error("failed to execute info page template", zap.String("id", id), zap.Error(err))
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
}

// handleBoxDrawer returns the details drawer for one box as an HTML fragment.
// The dashboard loads it when a box is clicked rather than embedding a drawer
// for every box in the page, which made large dashboards slow to load.
func handleBoxDrawer(w http.ResponseWriter, r *http.Request) {
	id := boxIDParam(r)
	box, err := boxStore.GetByID(id)
	if err != nil {
		http.Error(w, "Box not found", http.StatusNotFound)
		return
	}

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	if err := templates.ExecuteTemplate(w, TemplateDrawerInfo, box); err != nil {
		logger.Error("failed to execute drawer template", zap.String("id", id), zap.Error(err))
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
	}
}

func runDashboard(ctx context.Context) {
	if options.Debug {
		logger.Info("Starting Dashboard")
	}

	// Load templates
	if err := loadTemplates(); err != nil {
		logger.Fatal("Failed to load templates", zap.Error(err))
	}

	// Setup routes
	r := chi.NewRouter()
	r.Get("/box/{id}", handleBox)
	r.Get("/box/{id}/drawer", handleBoxDrawer)
	http.Handle("/box/", r)
	http.HandleFunc("/", handleRoot)
	http.HandleFunc("/health", handleStatus)
	http.Handle("/static/", http.StripPrefix("/static/", http.FileServer(http.Dir(options.StaticPath))))

	// Start server
	listenAddr := fmt.Sprintf(":%s", options.SitePort)
	logger.Info("HTTP server listening", zap.String("address", listenAddr))

	server := &http.Server{
		Addr:    listenAddr,
		Handler: nil, // Use DefaultServeMux
	}

	// Run server with context cancellation support
	go func() {
		<-ctx.Done()
		logger.Info("Shutting down HTTP server")
		if err := server.Close(); err != nil {
			logger.Error("Error closing server", zap.Error(err))
		}
	}()

	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		logger.Fatal("HTTP server failed", zap.Error(err))
	}
}
