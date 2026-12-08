package com.db.dbworld.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

@ConfigurationProperties(prefix = "jwt")
public record JwtProperties(
        String publicKey,
        String privateKey,
        String publicKeyPath,
        String privateKeyPath,
        Duration accessTokenTtl,
        Duration refreshTokenTtl,
        // Web and API share a site. Native clients use the secure-storage token header.
        // The local profile overrides Secure for plain-http development.
        Boolean refreshCookieSecure,
        String refreshCookieSameSite
) {
    public boolean cookieSecure() {
        return refreshCookieSecure == null || refreshCookieSecure; // default true
    }

    public String cookieSameSite() {
        return (refreshCookieSameSite == null || refreshCookieSameSite.isBlank())
                ? "Lax" : refreshCookieSameSite;
    }
}
