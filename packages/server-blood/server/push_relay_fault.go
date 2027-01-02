package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"strings"
	"syscall"
	"time"
)

var socketFaults = []struct {
	code    syscall.Errno
	windows syscall.Errno
	name    string
}{
	{syscall.ECONNREFUSED, 10061, "ECONNREFUSED"},
	{syscall.ECONNRESET, 10054, "ECONNRESET"},
	{syscall.ETIMEDOUT, 10060, "ETIMEDOUT"},
	{syscall.EHOSTUNREACH, 10065, "EHOSTUNREACH"},
	{syscall.ENETUNREACH, 10051, "ENETUNREACH"},
	{syscall.EADDRNOTAVAIL, 10049, "EADDRNOTAVAIL"},
	{syscall.ECONNABORTED, 10053, "ECONNABORTED"},
	{syscall.EACCES, 10013, "EACCES"},
	{syscall.EPERM, 0, "EPERM"},
	{syscall.EPIPE, 0, "EPIPE"},
}

func socketFault(err error) string {
	var code syscall.Errno
	if errors.As(err, &code) {
		for _, known := range socketFaults {
			if code == known.code || known.windows != 0 && code == known.windows {
				return known.name
			}
		}
	}
	return ""
}

// The words the settings have always shown for a relay that cannot be reached.
func relayFault(u *url.URL, err error) string {
	var name *net.DNSError
	var untrusted *tls.CertificateVerificationError
	var record tls.RecordHeaderError
	var op *net.OpError
	code := socketFault(err)
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return "control socket open timeout"
	case errors.As(err, &name):
		if name.IsNotFound {
			return "getaddrinfo ENOTFOUND " + name.Name
		}
		return "getaddrinfo EAI_AGAIN " + name.Name
	case errors.As(err, &untrusted):
		return certificateFault(untrusted)
	case errors.As(err, &record):
		return "write EPROTO wrong version number"
	case errors.As(err, &op) && code != "" && op.Op == "dial" && op.Addr != nil:
		if manyAddresses(u.Hostname()) {
			return relayClosed(1006, "")
		}
		local := ""
		if code == "ENETUNREACH" {
			local = " - Local (0.0.0.0:0)"
			if strings.HasPrefix(op.Addr.String(), "[") {
				local = " - Local (:::0)"
			}
		}
		return "connect " + code + " " + strings.NewReplacer("[", "", "]", "").Replace(op.Addr.String()) + local
	case code != "":
		if op != nil && op.Op == "write" {
			return "write " + code
		}
		return "read " + code
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		if u.Scheme == "https" {
			return "Client network socket disconnected before secure TLS connection was established"
		}
		return "socket hang up"
	case strings.Contains(err.Error(), "malformed HTTP"):
		return "Parse Error: Expected HTTP/, RTSP/ or ICE/"
	}
	return err.Error()
}

// Somebody with several addresses is refused once for each, and no single reason is named.
func manyAddresses(host string) bool {
	ctx, stop := context.WithTimeout(context.Background(), 2*time.Second)
	defer stop()
	all, err := net.DefaultResolver.LookupHost(ctx, host)
	return err == nil && len(all) > 1
}

func certificateFault(fault *tls.CertificateVerificationError) string {
	var host x509.HostnameError
	var invalid x509.CertificateInvalidError
	var unknown x509.UnknownAuthorityError
	switch {
	case errors.As(fault, &host):
		return hostnameFault(host)
	case errors.As(fault, &invalid) && invalid.Reason == x509.Expired:
		if time.Now().Before(invalid.Cert.NotBefore) {
			return "certificate is not yet valid"
		}
		return "certificate has expired"
	case errors.As(fault, &unknown) && len(fault.UnverifiedCertificates) > 0:
		chain := fault.UnverifiedCertificates
		last := chain[len(chain)-1]
		self := string(last.RawIssuer) == string(last.RawSubject)
		switch {
		case self && len(chain) == 1:
			return "self-signed certificate"
		case self:
			return "self-signed certificate in certificate chain"
		case len(chain) == 1:
			return "unable to verify the first certificate"
		}
		return "unable to get local issuer certificate"
	}
	return fault.Err.Error()
}

func hostnameFault(fault x509.HostnameError) string {
	addresses, names := []string{}, []string{}
	for _, name := range fault.Certificate.DNSNames {
		names = append(names, "DNS:"+name)
	}
	for _, address := range fault.Certificate.IPAddresses {
		addresses = append(addresses, address.String())
		names = append(names, "IP Address:"+address.String())
	}
	text := "Hostname/IP does not match certificate's altnames: "
	if net.ParseIP(fault.Host) != nil {
		return text + "IP: " + fault.Host + " is not in the cert's list: " + strings.Join(addresses, ", ")
	}
	if len(names) == 0 {
		return text + "Host: " + fault.Host + ". is not cert's CN: " + fault.Certificate.Subject.CommonName
	}
	return text + "Host: " + fault.Host + ". is not in the cert's altnames: " + strings.Join(names, ", ")
}

func relayClosed(code int, reason string) string {
	if reason != "" {
		reason = ": " + reason
	}
	return fmt.Sprintf("control socket closed (%d%s)", code, reason)
}

// What the close frame of the relay says, 1005 when it says nothing.
func closeWords(body []byte) (int, string) {
	if len(body) < 2 {
		return 1005, ""
	}
	return int(binary.BigEndian.Uint16(body)), string(body[2:])
}
