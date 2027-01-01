package main

// Where the accounts meet the rest of the server.
func (r *acctRuntime) access(kind, account string, live []string, epoch float64) {}
func (r *acctRuntime) signedOut(row acctRow)                                    {}
func (r *acctRuntime) keysChanged(account, inc string)                          {}
func (r *acctRuntime) membersChanged(account string, pin loginPin, live []string) {}
func (r *acctRuntime) notice(kind string)                                       {}
func (r *acctRuntime) syncNotice(namespace string)                              {}
func (r *acctRuntime) pageNotice(account string, message map[string]any)        {}
func (r *acctRuntime) forgetSync(space string)                                  {}
func (e *acctEntry) cutovers(inc string, ring acctRing) any                     { return nil }
