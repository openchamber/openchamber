package main

import "context"

func (o managedCredentialOwner) SigninOAuth(ctx context.Context) ([]signinRecord, error) {
	entries, err := o.CredentialList(ctx)
	if err != nil || entries == nil {
		return nil, accountUnavailable
	}
	records := []signinRecord{}
	for _, entry := range entries {
		id := entry.IntegrationID
		if signinRoute(id) != "opencode" || entry.Value.Type != "oauth" {
			continue
		}
		account, ok := entry.Value.Metadata["accountID"].(string)
		if !ok {
			account, ok = entry.Value.Metadata["orgID"].(string)
		}
		if !ok {
			account = id
		}
		method := entry.Value.MethodID
		records = append(records, signinRecord{account, nil, account, &method, id})
	}
	return records, nil
}
