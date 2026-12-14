FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -q dependency:go-offline
COPY src ./src
RUN mvn -q package -DskipTests

FROM eclipse-temurin:21-jre-alpine
# Alpine security fixes published after this base image (re-applied on every build).
RUN apk upgrade --no-cache
RUN addgroup -S app && adduser -S -G app app
WORKDIR /app
COPY --from=build /src/target/customer-service-1.0.0.jar app.jar
EXPOSE 8081
USER app
ENTRYPOINT ["java", "-jar", "app.jar"]
