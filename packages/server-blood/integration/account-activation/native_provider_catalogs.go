package main

import "context"

// Each callback is the pinned owner's full listOAuthAccounts projection,
// including inactive accounts. Loss of the store must return an error or nil.
// The status port checks the binding and consent around this call.
type nativeProviderCatalogs struct {
	GitHub, SourceControl func(context.Context) ([]signinRecord, error)
}

func (c nativeProviderCatalogs) read(ctx context.Context, scope string) ([]byte, error) {
	var list func(context.Context) ([]signinRecord, error)
	switch scope {
	case "github":
		list = c.GitHub
	case "source-control":
		list = c.SourceControl
	}
	if list == nil || ctx.Err() != nil {
		return nil, accountUnavailable
	}
	rows, err := list(ctx)
	if err != nil || ctx.Err() != nil || !validProviderRows(scope, rows) {
		return nil, accountUnavailable
	}
	data := signinJSON(syncMap{"scope": scope, "complete": true, "data": rows})
	if len(data) == 0 || len(data) > 8<<20 || ctx.Err() != nil {
		return nil, accountUnavailable
	}
	return data, nil
}

func validProviderRows(scope string, rows []signinRecord) bool {
	if rows == nil {
		return false
	}
	seen := make(map[string]bool, len(rows))
	for _, row := range rows {
		if !row.valid() || row.Method != nil || row.Instance == nil || *row.Instance == "" ||
			signinRoute(row.Provider) != "source-control" || scope == "github" && row.Provider != "github" {
			return false
		}
		id := row.id()
		if seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}
