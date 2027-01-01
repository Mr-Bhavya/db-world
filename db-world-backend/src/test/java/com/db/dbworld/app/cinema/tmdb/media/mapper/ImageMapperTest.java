package com.db.dbworld.app.cinema.tmdb.media.mapper;

import com.db.dbworld.app.cinema.tmdb.media.entity.BackdropImageEntity;
import com.db.dbworld.app.cinema.tmdb.media.entity.ImageEntity;
import com.db.dbworld.app.cinema.tmdb.media.entity.LogoImageEntity;
import com.db.dbworld.app.cinema.tmdb.media.entity.PosterImageEntity;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mapstruct.factory.Mappers;

import static org.assertj.core.api.Assertions.assertThat;

class ImageMapperTest {
    private final ImageMapper mapper = Mappers.getMapper(ImageMapper.class);
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void serializesEachImageCategoryFromTheEntity() {
        assertImageType(new BackdropImageEntity(), "Backdrop");
        assertImageType(new PosterImageEntity(), "Poster");
        assertImageType(new LogoImageEntity(), "Logo");
    }

    private void assertImageType(ImageEntity image, String expected) {
        image.setFilePath("/example.jpg");
        var dto = mapper.toDto(image);
        assertThat(dto.getFilePath()).isEqualTo("/example.jpg");
        assertThat(objectMapper.valueToTree(dto).path("imageType").asText()).isEqualTo(expected);
    }
}
