package httpapi

import (
	"net/http"

	"github.com/trick77/ship/kit/httpx"
)

// me answers GET /api/v1/me: who is calling and what the UI may offer.
func (a *api) me(w http.ResponseWriter, r *http.Request) {
	type body struct {
		Authenticated bool   `json:"authenticated"`
		Name          string `json:"name,omitempty"`
		Import        bool   `json:"import"`
	}
	claims, ok := a.d.Auth.Check(r)
	if !ok {
		httpx.WriteJSON(w, http.StatusOK, body{Import: a.d.ImportEnabled})
		return
	}
	name := claims.Name
	if name == "" {
		name = claims.Username()
	}
	httpx.WriteJSON(w, http.StatusOK, body{Authenticated: true, Name: name, Import: a.d.ImportEnabled})
}
