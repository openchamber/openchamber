package main

// Each borrow pins the switches before the owner is acquired. Consent alone
// supplies neither a client nor permission to open a profile or a key.
func (a *activation) managedPermissions(b accountBinding) func(accountBinding, string) string {
	if a == nil || a.loginSession == nil || b != a.Binding() {
		return pinManagedPermissions(b, nil)
	}
	return pinManagedPermissions(b, a.SyncGrant)
}

func pinManagedPermissions(b accountBinding, current func(accountBinding, string) string) func(accountBinding, string) string {
	var secrets, ssh string
	if current != nil && b.Allowed && b.Secrets {
		secrets = current(b, "secrets")
		ssh = current(b, "ssh-keys")
	}
	return func(pin accountBinding, ns string) string {
		if pin != b {
			return ""
		}
		var generation string
		switch ns {
		case "secrets":
			generation = secrets
		case "ssh-keys":
			generation = ssh
		}
		if generation == "" || current(pin, ns) != generation {
			return ""
		}
		return generation
	}
}
