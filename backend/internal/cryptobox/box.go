// Package cryptobox encrypts PS5 registration secrets at rest.
// The scheme is AES-256-GCM. The key is DEVICE_KEY (32 bytes). The nonce
// is random per ciphertext and is prepended to the blob. Plaintext,
// keys and nonces must never be written to logs.
package cryptobox

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
)

const keyLen = 32

var ErrKey = errors.New("device key must be 32 bytes")

// Box seals and opens blobs with one key.
type Box struct {
	aead cipher.AEAD
}

func New(key []byte) (*Box, error) {
	if len(key) != keyLen {
		return nil, ErrKey
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &Box{aead: aead}, nil
}

// Seal returns nonce || ciphertext. The same plaintext seals to a
// different blob every call.
func (b *Box) Seal(plain []byte) ([]byte, error) {
	nonce := make([]byte, b.aead.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, fmt.Errorf("nonce: %w", err)
	}
	out := b.aead.Seal(nonce, nonce, plain, nil)
	return out, nil
}

// Open reverses Seal. The error is generic so callers cannot probe padding.
func (b *Box) Open(blob []byte) ([]byte, error) {
	ns := b.aead.NonceSize()
	if len(blob) < ns {
		return nil, errors.New("ciphertext too short")
	}
	nonce, ct := blob[:ns], blob[ns:]
	plain, err := b.aead.Open(nil, nonce, ct, nil)
	if err != nil {
		return nil, errors.New("ciphertext rejected")
	}
	return plain, nil
}
