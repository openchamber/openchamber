package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"encoding/json/jsontext"
	"math/big"
	"strings"

	"ocplace/plat"
	"os"
)

type projectProof struct {
	Version    int               `json:"v"`
	ID         string            `json:"serverId"`
	Signing    map[string]string `json:"signingPublicJwk"`
	Encryption map[string]string `json:"encryptionPublicJwk"`
	Signature  string            `json:"signature"`
}

func (p projectProof) statement() string {
	key, _ := json.Marshal(p.Encryption)
	return "openchamber-machine-file-key-v1." + p.ID + "." + string(key)
}

func projectDecode(s string) []byte {
	b, err := url64.Strict().DecodeString(s)
	if err != nil || url64.EncodeToString(b) != s {
		return nil
	}
	return b
}

func projectPoint(k map[string]string) []byte {
	x, y := projectDecode(k["x"]), projectDecode(k["y"])
	if len(k) != 4 || k["kty"] != "EC" || k["crv"] != "P-256" || len(x) != 32 || len(y) != 32 {
		return nil
	}
	return append(append([]byte{4}, x...), y...)
}

func projectSigned(id string, signing map[string]string, statement, sig string) bool {
	canonical, _ := json.Marshal(signing)
	sum := sha256.Sum256(canonical)
	key, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), projectPoint(signing))
	signature := projectDecode(sig)
	hash := sha256.Sum256([]byte(statement))
	return url64.EncodeToString(sum[:]) == id && err == nil && len(signature) == 64 &&
		ecdsa.Verify(key, hash[:], new(big.Int).SetBytes(signature[:32]), new(big.Int).SetBytes(signature[32:]))
}

func (p projectProof) verify(id string) (*ecdh.PublicKey, error) {
	if p.Version != 1 || p.ID != id || !projectSigned(id, p.Signing, p.statement(), p.Signature) {
		return nil, badPush
	}
	return ecdh.P256().NewPublicKey(projectPoint(p.Encryption))
}

// node-self/file-seal.ts and relay/sealed-box.ts: the ephemeral public
// point is also the salt. The purpose and recipient are authenticated.
func projectBox(private *ecdh.PrivateKey, public *ecdh.PublicKey, point []byte) (cipher.AEAD, error) {
	secret, err := private.ECDH(public)
	if err != nil {
		return nil, err
	}
	defer clear(secret)
	key, err := hkdf.Key(sha256.New, secret, point, "openchamber-machine-files-v1", 32)
	if err != nil {
		return nil, err
	}
	defer clear(key)
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func projectTransfer(dir int, in relayFrame) ([]byte, error) {
	var request struct {
		Dev, Inode                uint64
		Origin, Directory, Sealed string
		Files, To, Excluded       []string
		Nested                    bool
		Proof                     projectProof
	}
	if in.Op == "project-write" {
		reply, err := projectWrite(in.Path, in.Body)
		if err == nil {
			return reply, nil
		}
		failure, ok := err.(projectWriteFailure)
		if !ok {
			failure = projectWriteFailure{status: 500, message: err.Error()}
		}
		type writeAnswer struct {
			Status int    `json:"status"`
			Code   string `json:"code,omitempty"`
			Error  string `json:"error"`
		}
		return json.Marshal(writeAnswer{Status: failure.status, Code: failure.code, Error: failure.message})
	}
	if !jsontext.Value(in.Body).IsValid() || json.Unmarshal(in.Body, &request) != nil {
		return nil, badPush
	}
	aad, _ := json.Marshal([]string{in.ServerID, "project-files"})
	if in.Op == "project-verify" {
		if _, err := request.Proof.verify(in.ServerID); err != nil {
			return nil, err
		}
		return json.Marshal(request.Proof.Encryption)
	}
	if in.Op == "project-take" {
		plain, taken, err := projectTake(in.Path, request.Directory, request.Files, request.Excluded)
		if err != nil {
			return nil, err
		}
		if taken != nil {
			return json.Marshal(taken)
		}
		defer clear(plain)
		recipient, err := request.Proof.verify(in.ServerID)
		if err != nil {
			return nil, err
		}
		sealed, err := projectSeal(recipient, plain, aad)
		if err != nil {
			return nil, err
		}
		return json.Marshal(map[string]string{"sealed": sealed})
	}
	if in.Op == "project-origin" || in.Op == "project-seal" || in.Op == "project-check" {
		open := openProject
		if request.Nested {
			open = openSource
		}
		repo, err := open(in.Path, request.Dev, request.Inode)
		if err != nil {
			return nil, err
		}
		defer repo.close()
		if in.Op == "project-origin" && request.Nested {
			return json.Marshal(map[string]string{"url": repo.url, "remote": repo.remote, "prefix": strings.TrimSuffix(repo.prefix, "/")})
		}
		if in.Op == "project-origin" {
			return json.Marshal(map[string]string{"url": repo.url})
		}
		if in.Op == "project-check" {
			if repo.url != request.Origin {
				return nil, badPush
			}
			return repo.check(request.Directory, request.Files, request.To)
		}
		recipient, err := request.Proof.verify(in.ServerID)
		if err != nil || repo.url != request.Origin {
			return nil, badPush
		}
		plain, err := repo.read(request.Directory, request.Files, request.To)
		if err != nil {
			return nil, err
		}
		defer clear(plain)
		sealed, err := projectSeal(recipient, plain, aad)
		if err != nil {
			return nil, err
		}
		return json.Marshal(map[string]string{"sealed": sealed})
	}
	own, signer, key, err := projectKeys(dir)
	if err != nil {
		return nil, err
	}
	if in.Op == "project-key" {
		proof := projectProof{Version: 1, ID: own, Signing: pushJWK(signer), Encryption: pushJWK(key)}
		signed, err := relaySignature(signer, proof.statement())
		var result map[string]string
		if err != nil || json.Unmarshal(signed, &result) != nil {
			return nil, badPush
		}
		proof.Signature = result["sig"]
		return json.Marshal(proof)
	}
	if in.Op != "project-unseal" {
		return nil, badPush
	}
	aad, _ = json.Marshal([]string{own, "project-files"})
	plain, err := projectOpen(key, request.Sealed, aad)
	if err != nil || !json.Valid(plain) {
		return nil, badPush
	}
	return plain, nil
}

func projectSeal(recipient *ecdh.PublicKey, plain, aad []byte) (string, error) {
	ephemeral, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return "", err
	}
	point := ephemeral.PublicKey().Bytes()
	box, err := projectBox(ephemeral, recipient, point)
	if err != nil {
		return "", err
	}
	header := make([]byte, 78)
	header[0] = 1
	copy(header[1:], point)
	rand.Read(header[66:])
	wire := box.Seal(header, header[66:], plain, aad)
	return url64.EncodeToString(wire), nil
}

// The keys of this computer as they are now. They are made the first time
// somebody needs them, and a new identity counts from that moment on.
func projectKeys(dir int) (string, *ecdsa.PrivateKey, *ecdsa.PrivateKey, error) {
	root, err := plat.Root(dir)
	if err != nil {
		return "", nil, nil, err
	}
	defer root.Close()
	obj, err := relayRead(root, pushIdentityFile)
	if os.IsNotExist(err) || err == nil && (obj["signingKey"] == nil || obj["encryptionKey"] == nil) {
		if _, err = relaySigningKey(dir, relayFrame{Op: "host-prepare"}); err != nil {
			return "", nil, nil, err
		}
		obj, err = relayRead(root, pushIdentityFile)
	}
	if err != nil {
		return "", nil, nil, err
	}
	signer, err := relayPair(obj["signingKey"])
	if err != nil {
		return "", nil, nil, badPush
	}
	key, err := relayPair(obj["encryptionKey"])
	if err != nil || signer.Equal(key) {
		return "", nil, nil, badPush
	}
	return relayIdentity(signer), signer, key, nil
}

func projectOpen(key *ecdsa.PrivateKey, sealed string, aad []byte) ([]byte, error) {
	wire := projectDecode(sealed)
	if len(wire) < 94 || wire[0] != 1 {
		return nil, badPush
	}
	point := wire[1:66]
	peer, err := ecdh.P256().NewPublicKey(point)
	if err != nil {
		return nil, err
	}
	private, err := key.ECDH()
	if err != nil {
		return nil, err
	}
	box, err := projectBox(private, peer, point)
	if err != nil {
		return nil, err
	}
	return box.Open(nil, wire[66:78], wire[78:], aad)
}
