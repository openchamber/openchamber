package com.openchamber.app;

import android.content.Context;
import android.util.Base64;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

/** Stores the local UI password in the app's no-backup private storage. */
final class LocalServerCredentialStore {
    private static final SecureRandom RANDOM = new SecureRandom();

    private LocalServerCredentialStore() {}

    static File credentialDirectory(Context context) {
        return new File(context.getNoBackupFilesDir(), "local-linux");
    }

    static File passwordFile(Context context) {
        return new File(credentialDirectory(context), "ui-password");
    }

    static File processGroupFile(Context context) {
        return new File(credentialDirectory(context), "server.pgid");
    }

    static synchronized String getOrCreate(Context context) throws IOException {
        File passwordFile = passwordFile(context);
        if (passwordFile.isFile()) {
            String existing = read(passwordFile).trim();
            if (isValidPassword(existing)) return existing;
            if (!passwordFile.delete()) throw new IOException("Could not replace invalid local UI password");
        }

        File parent = passwordFile.getParentFile();
        if (parent == null || (!parent.isDirectory() && !parent.mkdirs())) {
            throw new IOException("Could not create local runtime credential directory");
        }

        byte[] entropy = new byte[32];
        RANDOM.nextBytes(entropy);
        String password = "OC-" + Base64.encodeToString(
            entropy,
            Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING
        );
        File temporary = new File(parent, "ui-password.tmp");
        if (temporary.exists() && !temporary.delete()) throw new IOException("Could not clear temporary password file");

        try (FileOutputStream output = new FileOutputStream(temporary, false)) {
            output.write(password.getBytes(StandardCharsets.UTF_8));
            output.getFD().sync();
        }
        temporary.setReadable(false, false);
        temporary.setWritable(false, false);
        temporary.setReadable(true, true);
        temporary.setWritable(true, true);

        if (passwordFile.exists() && !passwordFile.delete()) {
            temporary.delete();
            throw new IOException("Could not replace local UI password");
        }
        if (!temporary.renameTo(passwordFile)) {
            temporary.delete();
            throw new IOException("Could not atomically install local UI password");
        }
        passwordFile.setReadable(false, false);
        passwordFile.setWritable(false, false);
        passwordFile.setReadable(true, true);
        passwordFile.setWritable(true, true);
        return password;
    }

    private static String read(File file) throws IOException {
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] bytes = new byte[256];
            int count = input.read(bytes);
            if (count < 0 || count == bytes.length) throw new IOException("Invalid local UI password file");
            return new String(bytes, 0, count, StandardCharsets.UTF_8);
        }
    }

    private static boolean isValidPassword(String value) {
        if (value.length() != 46 || !value.startsWith("OC-")) return false;
        for (int index = 3; index < value.length(); index++) {
            char c = value.charAt(index);
            if (!((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
                || (c >= '0' && c <= '9') || c == '-' || c == '_')) return false;
        }
        return true;
    }
}
