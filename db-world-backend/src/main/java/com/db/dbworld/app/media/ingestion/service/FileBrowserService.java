package com.db.dbworld.app.media.ingestion.service;

import com.db.dbworld.app.media.ingestion.model.FileBrowserItem;
import com.db.dbworld.config.AppProperties;
import com.db.dbworld.app.filemanager.location.FileLocationEntity;
import com.db.dbworld.app.filemanager.location.FileLocationService;
import com.db.dbworld.app.filemanager.path.PathJail;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Objects;
import java.util.stream.Stream;

/**
 * Lists files and directories inside the configured stream-path or temp-path roots.
 * Only paths strictly within the allowed root are served (no path-traversal).
 */
@Log4j2
@Service
@RequiredArgsConstructor
public class FileBrowserService {

    private final AppProperties runtimeProperties;
    private final FileLocationService fileLocationService;

    private static final List<String> MEDIA_EXTENSIONS = List.of(
            "mkv", "mp4", "avi", "mov", "wmv", "flv", "webm",
            "m4v", "ts", "m2ts", "mpg", "mpeg",
            "mp3", "flac", "aac", "ogg", "wav", "m4a", "opus",
            "zip", "rar", "7z", "tar"
    );

    /**
     * @param root    "stream" or "temp"
     * @param subPath relative sub-path within root, e.g. "" or "Movies/Action"
     */
    public List<FileBrowserItem> browse(String root, String subPath) throws IOException {
        log.debug("browse root={} subPath={}", root, subPath);
        Path base = resolveRoot(root).toRealPath();
        Path candidate = subPath == null || subPath.isBlank()
                ? base
                : base.resolve(subPath).normalize();

        if (!candidate.startsWith(base)) {
            log.warn("Rejecting path traversal attempt — root={}, subPath={}, target={}", root, subPath, candidate);
            throw new SecurityException("Path traversal attempt: " + subPath);
        }

        if (!Files.exists(candidate)) {
            log.warn("Browse path missing — root={}, target={}", root, candidate);
            throw new IllegalArgumentException("Folder does not exist: " + subPath);
        }

        // Re-check after resolving symlinks so a link inside the root can't point outside it.
        Path target = candidate.toRealPath();
        if (!target.startsWith(base)) {
            log.warn("Rejecting symlink escape — root={}, subPath={}, real={}", root, subPath, target);
            throw new SecurityException("Path traversal attempt: " + subPath);
        }
        if (!Files.isDirectory(target)) {
            throw new IllegalArgumentException("Not a folder: " + subPath);
        }

        try (Stream<Path> stream = Files.list(target)) {
            return stream
                    .filter(p -> !p.getFileName().toString().startsWith("."))
                    .filter(p -> Files.isDirectory(p) || isMediaOrArchive(p))
                    .sorted((a, b) -> {
                        boolean aDir = Files.isDirectory(a);
                        boolean bDir = Files.isDirectory(b);
                        if (aDir != bDir) return aDir ? -1 : 1;
                        return a.getFileName().toString().compareToIgnoreCase(b.getFileName().toString());
                    })
                    .map(p -> toItem(p, base))
                    .toList();
        }
    }

    public String resolveAbsolutePath(String root, String subPath) throws IOException {
        Path base = resolveRoot(root).toRealPath();
        Path candidate = subPath == null || subPath.isBlank()
                ? base
                : base.resolve(subPath).normalize();
        if (!candidate.startsWith(base) || !Files.exists(candidate)) {
            throw new SecurityException("Invalid server path");
        }
        Path real = candidate.toRealPath();
        if (!real.startsWith(base)) throw new SecurityException("Invalid server path");
        return real.toString();
    }

    public List<String> listMediaNames(String root, String subPath) throws IOException {
        Path directory = Path.of(resolveAbsolutePath(root, subPath));
        if (!Files.isDirectory(directory)) return List.of(directory.getFileName().toString());
        try (Stream<Path> paths = Files.walk(directory)) {
            return paths.filter(Files::isRegularFile)
                    .filter(path -> isMediaOrArchive(path))
                    .map(path -> path.getFileName().toString())
                    .sorted(String.CASE_INSENSITIVE_ORDER)
                    .toList();
        }
    }

    public List<FileLocationEntity> listUploadLocations() {
        return fileLocationService.listEnabled().stream()
                .filter(location -> {
                    try {
                        Path base = Path.of(location.getAbsolutePath()).toRealPath();
                        return isAllowedRoot(base);
                    } catch (IOException | RuntimeException ignored) {
                        return false;
                    }
                })
                .toList();
    }

    public String resolveUploadPath(String locationId, String relativePath) throws IOException {
        Path base = fileLocationService.resolveBase(locationId).toRealPath();
        if (!isAllowedRoot(base)) throw new SecurityException("Upload location is not allowed for media ingestion");
        Path target = PathJail.resolve(base, relativePath).toRealPath();
        if (!target.startsWith(base)) throw new SecurityException("Invalid uploaded file path");
        return target.toString();
    }

    private boolean isAllowedRoot(Path path) {
        return List.of(runtimeProperties.getStreamPath(), runtimeProperties.getTempPath()).stream()
                .filter(Objects::nonNull)
                .anyMatch(root -> {
                    try {
                        return path.startsWith(root.toRealPath());
                    } catch (IOException e) {
                        return path.startsWith(root.toAbsolutePath().normalize());
                    }
                });
    }

    private Path resolveRoot(String root) {
        if (root == null) throw new IllegalArgumentException("root is required ('stream' or 'temp')");
        return switch (root.toLowerCase()) {
            case "stream" -> {
                Path p = runtimeProperties.getStreamPath();
                if (p == null) throw new IllegalStateException("app.stream-path not configured");
                yield p;
            }
            case "temp" -> {
                Path p = runtimeProperties.getTempPath();
                if (p == null) throw new IllegalStateException("app.paths.temp not configured");
                yield p;
            }
            default -> throw new IllegalArgumentException("Unknown root: " + root + ". Use 'stream' or 'temp'");
        };
    }

    private boolean isMediaOrArchive(Path p) {
        String name = p.getFileName().toString().toLowerCase();
        int dot = name.lastIndexOf('.');
        if (dot < 0) return false;
        return MEDIA_EXTENSIONS.contains(name.substring(dot + 1));
    }

    private FileBrowserItem toItem(Path p, Path base) {
        boolean isDir = Files.isDirectory(p);
        String  name  = p.getFileName().toString();
        String  rel   = base.relativize(p).toString().replace("\\", "/");

        Long size = null;
        Long modified = null;
        try {
            if (!isDir) size = Files.size(p);
            modified = Files.getLastModifiedTime(p).toMillis();
        } catch (IOException ignored) { /* Unreadable entry; size and modified stay at their defaults. */ }

        String ext = null;
        if (!isDir) {
            int dot = name.lastIndexOf('.');
            if (dot >= 0) ext = name.substring(dot + 1).toLowerCase();
        }

        return new FileBrowserItem(
                name,
                p.toAbsolutePath().toString(),
                rel,
                isDir,
                size,
                modified,
                ext
        );
    }
}
